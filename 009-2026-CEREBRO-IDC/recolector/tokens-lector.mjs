/**
 * Lector de transcripciones PARA TOKENS (`tokens-agregado.mjs`): recorre `<proyectos>/**.jsonl` del mes en curso, incluidos los
 * subagentes (`<carpeta>/<sesion>/subagents/*.jsonl`), y suma el `usage` de cada linea al agregado. Es otro lector que el de
 * las sesiones (`sesiones-incremental.mjs`): no comparte su estado ni sus topes, para no mezclar lo que se cuenta con lo que se muestra.
 * - Lee por trozos acotados (nunca un archivo entero en memoria) y con un presupuesto de bytes por llamada, para que la primera
 *   pasada de un mes entero no bloquee al recolector ni crezca en memoria: una llamada que se queda sin presupuesto devuelve
 *   `terminado: false` y la siguiente sigue donde quedo.
 * - Lleva el desplazamiento por archivo (solo en memoria); una linea partida espera a la siguiente lectura; un archivo que se acorta
 *   o se reescribe se relee desde cero (las respuestas ya vistas no cuentan dos veces: lo impide el agregado).
 * - Por rol (monitor-4): cada respuesta se suma a su CONVERSACION (el nombre del archivo sin `.jsonl`; un subagente
 *   `<carpeta>/<conversacion>/subagents/<x>.jsonl` suma a su madre) y, SOLO en memoria, se anotan los indicios del rol: el titulo que la
 *   conversacion se puso, el nombre con que otras la anuncian (`from-name`) y si es una tarea programada (solo el id de la conversacion, nunca el nombre de la tarea). Nada de eso sale: `tokens.mjs` lo usa para resolver el rol.
 * - Tope de memoria: entre trozos se compara el RSS del proceso con `TOPE_RSS_PASADA`; si lo pasa, la pasada se corta, queda `sinLeer` >= 1
 *   (cifra parcial) y `cortada: true`.
 * - Solo archivos regulares, sin seguir enlaces; solo los modificados desde el inicio del mes de Bogota. Una linea de mas de
 *   `MAXIMO_LINEA` se salta sin leerla. Nada del contenido se guarda: solo los numeros del `usage` van al agregado.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { abrirRegular } from './lectura.mjs';
import { leerUso, DESCARTADA } from './tokens-agregado.mjs';
import { MAXIMO_LINEA, leerLinea } from './transcripcion.mjs';
import { instanteBogota } from './tiempo.mjs';

const TROZO_BYTES = 1024 * 1024;
const PROFUNDIDAD_MAX = 4;
const MAXIMO_ARCHIVOS = 20 * 1000;
const MAXIMO_ENTRADAS = 200 * 1000;
const SALTO = 0x0a;
const SIN_BYTES = Buffer.alloc(0);
/** Tope de memoria (RSS) de una pasada: al pasarlo se corta y la cifra queda parcial. */
export const TOPE_RSS_PASADA = 256 * 1024 * 1024;
/** Indicios de rol que se recuerdan (titulos y nombres): mas que cualquier cantidad real de conversaciones de un mes. */
const MAXIMO_INDICIOS = 50 * 1000;
/** Lo que marca una linea con un indicio de rol: el titulo propio, el nombre del agente, el remitente de un mensaje entrante o la etiqueta de una tarea programada. */
const MARCAS_INDICIO = ['customTitle', 'agentName', 'from-name=', '<scheduled-task'];
const RE_CONV = /\.jsonl$/;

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
  const interesa = (linea) => linea.includes('"usage"') || MARCAS_INDICIO.some((m) => linea.includes(m));
  let inicio = 0;
  for (;;) {
    const fin = datos.indexOf(SALTO, inicio);
    if (fin === -1) break;
    if (fin - inicio <= MAXIMO_LINEA && interesa(datos.subarray(inicio, fin))) contar(datos.toString('utf8', inicio, fin));
    inicio = fin + 1;
  }
  const resto = datos.subarray(inicio);
  return resto.length > MAXIMO_LINEA ? null : Buffer.from(resto);
}

/**
 * La conversacion y la carpeta de un archivo de transcripcion: `<carpeta>/<conv>.jsonl` o `<carpeta>/<conv>/subagents/<x>.jsonl`.
 * @returns {{conv: string, carpeta: string|null}}
 */
export function conversacionDe(proyectos, ruta) {
  const partes = path.relative(proyectos, ruta).split(path.sep);
  if (partes.length === 1) return { conv: partes[0].replace(RE_CONV, ''), carpeta: null };
  return { conv: partes[1].replace(RE_CONV, ''), carpeta: partes[0] };
}

/**
 * @param {{proyectos: string, agregado: {anio: number, mes: number, sumar: Function}, tamanoTrozo?: number, rss?: () => number, topeRss?: number}} datos
 *   `rss` y `topeRss`: la memoria del proceso y su tope (las pruebas inyectan la sonda)
 */
export function crearLector({ proyectos, agregado, tamanoTrozo = TROZO_BYTES, rss = () => process.memoryUsage.rss(), topeRss = TOPE_RSS_PASADA }) {
  const archivos = new Map();
  /** Respuestas descartadas por una cifra fuera de rango (solo este conteo; nada de su contenido). */
  const estado = { descartadas: 0, cortada: false };
  /** Solo en memoria: titulo propio y nombre con que otras anuncian a una conversacion, y su carpeta. Nunca salen ni se guardan. */
  const indicios = { titulos: new Map(), nombres: new Map(), carpetas: new Map(), tareas: new Set() };
  const recordar = (mapa, clave, valor) => { if (mapa.has(clave) || mapa.size < MAXIMO_INDICIOS) mapa.set(clave, valor); };
  const anotarIndicios = (texto, ahoraMs, conv) => {
    const l = leerLinea(texto, ahoraMs);
    if (l === null) return;
    // una tarea programada: solo la conversacion DEL ARCHIVO (la de un subagente es la de su madre), nunca el nombre de la tarea
    if (typeof l.tarea === 'string' && (indicios.tareas.has(conv) || indicios.tareas.size < MAXIMO_INDICIOS)) indicios.tareas.add(conv);
    if (typeof l.nombre === 'string') recordar(indicios.titulos, l.id, l.nombre);
    for (const m of l.mensajes) if (m.entrante && m.deSesion !== null && m.deNombre !== null) recordar(indicios.nombres, m.deSesion, m.deNombre);
  };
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
      const { conv, carpeta } = conversacionDe(proyectos, ruta);
      if (carpeta !== null) recordar(indicios.carpetas, conv, carpeta);
      const contar = (texto) => {
        const uso = texto.includes('"usage"') ? leerUso(texto) : null;
        if (uso === DESCARTADA) estado.descartadas += 1;
        else if (uso !== null) agregado.sumar(uso, ahoraMs, conv);
        if (MARCAS_INDICIO.some((m) => texto.includes(m))) anotarIndicios(texto, ahoraMs, conv);
      };
      let leidos = 0;
      while (registro.desplazamiento < st.size && leidos < maximo) {
        if (rss() > topeRss) { estado.cortada = true; break; }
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
    /** Los indicios de rol en memoria (titulos, nombres, carpetas y conversaciones de tareas programadas) para que `tokens.mjs` resuelva el rol; no se serializan. */
    indicios,
    /** @returns {number} cuantas respuestas se descartaron por una cifra fuera de rango desde que existe el lector */
    descartadas: () => estado.descartadas,
    /**
     * Sigue la pasada: lee lo que falte hasta gastar `presupuestoBytes`.
     * @param {{ahoraMs: number, presupuestoBytes?: number}} datos
     * @returns {Promise<{terminado: boolean, leidos: number, fallidas: number, sinLeer: number, listado: boolean, cortada: boolean}>} `sinLeer`: archivos que no se pudieron abrir o leer en esta llamada mas subcarpetas ilegibles
     *   (y, si la memoria cortó la pasada, los archivos que quedaron sin leer, al menos 1); `listado: false` si la carpeta no se pudo listar; `cortada: true` si el RSS paso el tope (la pasada cuenta como terminada, con cifra parcial)
     */
    async avanzar({ ahoraMs, presupuestoBytes = 64 * 1024 * 1024 }) {
      const lista = await listar(proyectos, desdeMs);
      if (lista === null) return { terminado: false, leidos: 0, fallidas: 0, sinLeer: 0, listado: false, cortada: false };
      let leidos = 0;
      let fallidas = 0;
      let alDia = 0;
      let terminado = true;
      estado.cortada = false;
      for (const ruta of lista.archivos) {
        if (leidos >= presupuestoBytes || estado.cortada) { terminado = false; break; }
        const r = await leerArchivo(ruta, ahoraMs, presupuestoBytes - leidos);
        leidos += r.leidos;
        if (r.fallo) fallidas += 1;
        if (r.alDia) alDia += 1;
        else terminado = false;
      }
      const sinLeerPorMemoria = estado.cortada ? Math.max(1, lista.archivos.length - alDia) : 0;
      return { terminado: terminado || estado.cortada, leidos, fallidas, sinLeer: fallidas + lista.ilegibles + sinLeerPorMemoria, listado: true, cortada: estado.cortada };
    },
  };
}
