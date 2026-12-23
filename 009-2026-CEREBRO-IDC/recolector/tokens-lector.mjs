/**
 * Lector de transcripciones PARA TOKENS (`tokens-agregado.mjs`): recorre `<proyectos>/**.jsonl` del mes en curso, incluidos los
 * subagentes (`<carpeta>/<sesion>/subagents/*.jsonl`), y suma el `usage` de cada linea al agregado. Es otro lector que el de
 * las sesiones (`sesiones-incremental.mjs`): no comparte su estado ni sus topes, para no mezclar lo que se cuenta con lo que se muestra.
 * - Lee por trozos acotados (nunca un archivo entero en memoria) y con un presupuesto de bytes por llamada, para que la primera
 *   pasada de un mes entero no bloquee al recolector ni crezca en memoria: una llamada que se queda sin presupuesto devuelve
 *   `terminado: false` y la siguiente sigue donde quedo.
 * - Lleva el desplazamiento por archivo (solo en memoria); una linea partida espera a la siguiente lectura; un archivo que se acorta
 *   o se reescribe se relee desde cero (las respuestas ya vistas no cuentan dos veces: lo impide el agregado).
 * - Solo archivos regulares, sin seguir enlaces; solo los modificados desde el inicio del mes de Bogota. Una linea de mas de
 *   `MAXIMO_LINEA` se salta sin leerla. Nada del contenido se guarda: solo los numeros del `usage` van al agregado.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { abrirRegular } from './lectura.mjs';
import { leerUso, DESCARTADA } from './tokens-agregado.mjs';
import { MAXIMO_LINEA } from './transcripcion.mjs';
import { instanteBogota } from './tiempo.mjs';

const TROZO_BYTES = 1024 * 1024;
const PROFUNDIDAD_MAX = 4;
const MAXIMO_ARCHIVOS = 20 * 1000;
const MAXIMO_ENTRADAS = 200 * 1000;
const SALTO = 0x0a;
const SIN_BYTES = Buffer.alloc(0);

/**
 * Los `*.jsonl` bajo la carpeta (hasta `PROFUNDIDAD_MAX` niveles), regulares y modificados desde `desdeMs`. Sin seguir enlaces.
 * @returns {Promise<{archivos: string[], ilegibles: number}|null>} `ilegibles`: subcarpetas que no se pudieron leer (se cuentan en `sin_leer`);
 *   `null` si la carpeta de transcripciones no se puede listar o el recorrido pasa los topes (mas entradas o archivos de los que se leen):
 *   ahi no hay una cifra que declarar parcial, es «sin dato»
 */
async function listar(proyectos, desdeMs) {
  const archivos = [];
  const cuenta = { entradas: 0, truncado: false, ilegibles: 0 };
  async function recorrer(dir, nivel) {
    let entradas;
    try {
      entradas = await fs.readdir(dir, { withFileTypes: true });
    } catch (err) {
      // una subcarpeta que desaparece mientras se recorre no cuenta; una que no se puede leer se cuenta en `sin_leer`
      if (nivel > 0 && err?.code !== 'ENOENT') cuenta.ilegibles += 1;
      return nivel !== 0;
    }
    for (const e of entradas) {
      cuenta.entradas += 1;
      if (cuenta.entradas > MAXIMO_ENTRADAS || archivos.length >= MAXIMO_ARCHIVOS) { cuenta.truncado = true; return true; }
      const ruta = path.join(dir, e.name);
      if (e.isDirectory() && nivel < PROFUNDIDAD_MAX) {
        await recorrer(ruta, nivel + 1);
      } else if (e.isFile() && e.name.endsWith('.jsonl')) {
        let falla = false;
        const st = await fs.lstat(ruta).catch((err) => { falla = err?.code !== 'ENOENT'; return null; });
        if (falla) cuenta.ilegibles += 1; // un archivo que no se puede inspeccionar cuenta en `sin_leer` (un ENOENT es uno que desaparecio)
        else if (st?.isFile() && st.mtimeMs >= desdeMs) archivos.push(ruta);
      }
    }
    return true;
  }
  return (await recorrer(proyectos, 0)) && !cuenta.truncado ? { archivos, ilegibles: cuenta.ilegibles } : null;
}

/** Parte `datos` en lineas completas y las pasa a `contar`; devuelve lo que sobra (linea partida) o `null` si hay que saltarla. */
function procesar(datos, contar) {
  let inicio = 0;
  for (;;) {
    const fin = datos.indexOf(SALTO, inicio);
    if (fin === -1) break;
    if (fin - inicio <= MAXIMO_LINEA && datos.subarray(inicio, fin).includes('"usage"')) contar(datos.toString('utf8', inicio, fin));
    inicio = fin + 1;
  }
  const resto = datos.subarray(inicio);
  return resto.length > MAXIMO_LINEA ? null : Buffer.from(resto);
}

/**
 * @param {{proyectos: string, agregado: {anio: number, mes: number, sumar: Function}, tamanoTrozo?: number}} datos
 */
export function crearLector({ proyectos, agregado, tamanoTrozo = TROZO_BYTES }) {
  const archivos = new Map();
  /** Respuestas descartadas por una cifra fuera de rango (solo este conteo; nada de su contenido). */
  const estado = { descartadas: 0 };
  const desdeMs = instanteBogota({ anio: agregado.anio, mes: agregado.mes, dia: 1, hora: 0, minuto: 0 });

  /** Lee de un archivo hasta `maximo` bytes nuevos; devuelve los bytes leidos y si quedo al dia. */
  async function leerArchivo(ruta, ahoraMs, maximo) {
    const abierto = await abrirRegular(ruta);
    if (!abierto.ok) return { leidos: 0, alDia: true, fallo: true };
    const { manejador, st } = abierto.valor;
    try {
      const previo = archivos.get(ruta);
      const reescrito = previo !== undefined && (st.size < previo.desplazamiento || st.ino !== previo.ino);
      const registro = previo === undefined || reescrito ? { desplazamiento: 0, pendiente: SIN_BYTES, saltando: false, ino: st.ino } : previo;
      const contar = (texto) => {
        const uso = leerUso(texto);
        if (uso === DESCARTADA) estado.descartadas += 1;
        else if (uso !== null) agregado.sumar(uso, ahoraMs);
      };
      let leidos = 0;
      while (registro.desplazamiento < st.size && leidos < maximo) {
        const largo = Math.min(tamanoTrozo, st.size - registro.desplazamiento, maximo - leidos);
        const trozo = Buffer.alloc(largo);
        const { bytesRead } = await manejador.read(trozo, 0, largo, registro.desplazamiento);
        if (bytesRead === 0) break;
        registro.desplazamiento += bytesRead;
        leidos += bytesRead;
        let datos = registro.pendiente.length === 0 ? trozo.subarray(0, bytesRead) : Buffer.concat([registro.pendiente, trozo.subarray(0, bytesRead)]);
        if (registro.saltando) {
          // el resto de una linea que paso del tope: se descarta hasta el siguiente salto de linea
          const fin = datos.indexOf(SALTO);
          registro.pendiente = SIN_BYTES;
          if (fin === -1) continue;
          registro.saltando = false;
          datos = datos.subarray(fin + 1);
        }
        const resto = procesar(datos, contar);
        registro.saltando = resto === null;
        registro.pendiente = resto ?? SIN_BYTES;
      }
      archivos.set(ruta, registro);
      return { leidos, alDia: registro.desplazamiento >= st.size, fallo: false };
    } catch {
      return { leidos: 0, alDia: true, fallo: true };
    } finally {
      await manejador.close().catch(() => {});
    }
  }

  return {
    /** @returns {number} cuantas respuestas se descartaron por una cifra fuera de rango desde que existe el lector */
    descartadas: () => estado.descartadas,
    /**
     * Sigue la pasada: lee lo que falte hasta gastar `presupuestoBytes`.
     * @param {{ahoraMs: number, presupuestoBytes?: number}} datos
     * @returns {Promise<{terminado: boolean, leidos: number, fallidas: number, sinLeer: number, listado: boolean}>} `sinLeer`: archivos que no se pudieron abrir o leer en esta llamada mas subcarpetas ilegibles; `listado: false` si la carpeta no se pudo listar
     */
    async avanzar({ ahoraMs, presupuestoBytes = 64 * 1024 * 1024 }) {
      const lista = await listar(proyectos, desdeMs);
      if (lista === null) return { terminado: false, leidos: 0, fallidas: 0, sinLeer: 0, listado: false };
      let leidos = 0;
      let fallidas = 0;
      let terminado = true;
      for (const ruta of lista.archivos) {
        if (leidos >= presupuestoBytes) { terminado = false; break; }
        const r = await leerArchivo(ruta, ahoraMs, presupuestoBytes - leidos);
        leidos += r.leidos;
        if (r.fallo) fallidas += 1;
        if (!r.alDia) terminado = false;
      }
      return { terminado, leidos, fallidas, sinLeer: fallidas + lista.ilegibles, listado: true };
    },
  };
}
