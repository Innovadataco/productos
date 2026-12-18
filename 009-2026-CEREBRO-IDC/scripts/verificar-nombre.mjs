#!/usr/bin/env node
/**
 * Verificacion posterior al despliegue: cuenta cuantas veces aparece el nombre del dueno en lo que Cerebro sirve
 * (foto.json y monitor.json de la entrega, el historial del estado y, con --puerto, el primer evento `foto` del SSE).
 * `--puerto` solo funciona con el SSE sin login (servidor con `--login no`): `/eventos` exige cookie y, con login, sale 2.
 *
 * Uso:
 *   plutil -extract ProgramArguments json -o - "$PLIST" | node scripts/verificar-nombre.mjs --entrega <dir> --estado <dir> [--puerto N]
 *
 * El nombre llega SOLO por stdin, dentro del arreglo JSON de ProgramArguments del plist (el valor que sigue a
 * `--nombre-dueno`): nunca por argv (se veria en `ps`), ni por variable de entorno, ni se escribe a disco, ni se imprime.
 * Ningun mensaje (de salida, de error ni de excepcion) lleva el valor ni un trozo de los archivos: todos son fijos.
 *
 * Criterio de cuenta: NFKC, sin caracteres de formato (\p{Cf}), minusculas y sin tildes (NFD sin marcas); se cuenta cada
 * aparicion del nombre plegado DENTRO del texto plegado (trozo de palabra incluido: mas estricto que el limpiador), en
 * TODOS los textos del JSON (valores y claves, a cualquier hondura), no en una lista de campos.
 *
 * Historial: `historial: N (1 archivos)` cuenta SOLO el archivo de mayor nombre (`AAAA-MM-DD.json`, el dia mas reciente; sin
 * reloj ni zona horaria). Los demas dias van aparte en `historial-anterior: N (k archivos)`, informativa y FUERA del codigo de
 * salida (conservan el nombre hasta la poda); todos se leen, y uno ilegible da 2.
 *
 * Nota de la raiz: el literal debe ser la raiz MAS CORTA del nombre (en ODIN solo aparece la forma corta). Con un literal
 * largo, las apariciones de la forma corta ni se limpian ni las ve este script (usa el mismo literal): el Lider confirma con
 * un conteo de la raiz antes de fijar el plist.
 *
 * Salida: 0 todo lo que cuenta en cero y todo leido · 1 hay apariciones (foto, monitor, dia reciente del historial o eventos) ·
 * 2 falta `--nombre-dueno` en el arreglo, el stdin no es un arreglo JSON de textos, el literal no es valido o no se pudo leer
 * algo · 64 argumentos invalidos.
 * Limite: el SSE solo se mira en 127.0.0.1 y su primer evento `foto`; un evento posterior no se revisa.
 */
import { lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { SEGUNDO_MS } from '../recolector/constantes.mjs';
import { nombreDuenoValido, REEMPLAZO } from '../recolector/nombre-dueno.mjs';

export const SALIDA_APARICIONES = 1;
export const SALIDA_NO_VERIFICABLE = 2;
export const SALIDA_USO = 64;

const OPCION_NOMBRE_DUENO = '--nombre-dueno';
const HOST_LOCAL = '127.0.0.1';
const RUTA_EVENTOS = '/eventos';
const PUERTO_MAX = 2 ** 16 - 1;
const PLAZO_SSE_MS = 10 * SEGUNDO_MS;
const PROFUNDIDAD_MAX = 64;
const TOPE_STDIN_BYTES = 2 ** 20;
const TOPE_ARCHIVO_BYTES = 2 ** 26;
const TOPE_SSE_BYTES = 2 ** 25;
const MARCAS_Y_FORMATO = /[\p{M}\p{Cf}]/gu;
const PUERTO_VALIDO = /^[1-9][0-9]{0,4}$/;
const USO = 'uso: verificar-nombre --entrega <dir> --estado <dir> [--puerto N]  (el arreglo ProgramArguments del plist, por stdin)';

/** Error con salida y mensaje FIJOS: nunca se arma con el valor, con un archivo ni con el mensaje de otra excepcion. */
class ErrorSalida extends Error {
  constructor(codigo, mensaje) {
    super(mensaje);
    this.codigo = codigo;
  }
}

const noVerificable = (mensaje) => new ErrorSalida(SALIDA_NO_VERIFICABLE, `error: ${mensaje}`);

/** NFKC, minusculas, NFD y fuera marcas (tildes) y caracteres de formato (cero-ancho, guion suave). */
export const plegarTexto = (texto) => texto.normalize('NFKC').toLowerCase().normalize('NFD').replace(MARCAS_Y_FORMATO, '');

function aparicionesEn(texto, plegadoNombre) {
  const plegado = plegarTexto(texto);
  let cuenta = 0;
  for (let i = plegado.indexOf(plegadoNombre); i !== -1; i = plegado.indexOf(plegadoNombre, i + plegadoNombre.length)) cuenta += 1;
  return cuenta;
}

/**
 * @param {unknown} dato JSON ya interpretado
 * @param {string} plegadoNombre el nombre ya plegado (no vacio)
 * @returns {number} apariciones en TODOS los textos (valores y claves); lanza si el dato pasa de PROFUNDIDAD_MAX niveles
 */
export function contarEn(dato, plegadoNombre) {
  let cuenta = 0;
  const pila = [[dato, 0]];
  while (pila.length > 0) {
    const [valor, nivel] = pila.pop();
    if (typeof valor === 'string') cuenta += aparicionesEn(valor, plegadoNombre);
    else if (valor !== null && typeof valor === 'object') {
      if (nivel >= PROFUNDIDAD_MAX) throw noVerificable('un archivo es demasiado hondo para revisarlo');
      if (Array.isArray(valor)) for (const v of valor) pila.push([v, nivel + 1]);
      else for (const k of Object.keys(valor)) { cuenta += aparicionesEn(k, plegadoNombre); pila.push([valor[k], nivel + 1]); }
    }
  }
  return cuenta;
}

/**
 * @param {unknown} arreglo lo que dio `plutil -extract ProgramArguments json`
 * @returns {string} el valor que sigue a `--nombre-dueno`; lanza (mensaje fijo) si no hay uno solo
 */
export function nombreDeProgramArguments(arreglo) {
  if (!Array.isArray(arreglo) || !arreglo.every((x) => typeof x === 'string')) throw noVerificable('el stdin no es un arreglo JSON de textos');
  const posiciones = arreglo.flatMap((x, i) => (x === OPCION_NOMBRE_DUENO ? [i] : []));
  if (posiciones.length !== 1 || posiciones[0] + 1 >= arreglo.length) throw noVerificable('falta --nombre-dueno (o esta repetido) en el arreglo');
  return arreglo[posiciones[0] + 1];
}

/** Lee el stdin entero (con tope) como texto. */
function leerStdin() {
  return new Promise((resolve, reject) => {
    const trozos = [];
    let bytes = 0;
    process.stdin.on('data', (c) => {
      bytes += c.length;
      if (bytes > TOPE_STDIN_BYTES) { reject(noVerificable('el stdin es demasiado grande')); process.stdin.destroy(); return; }
      trozos.push(c);
    });
    process.stdin.on('end', () => resolve(Buffer.concat(trozos).toString('utf8')));
    process.stdin.on('error', () => reject(noVerificable('no se pudo leer el stdin')));
  });
}

function interpretarStdin(texto) {
  let arreglo;
  try {
    arreglo = JSON.parse(texto);
  } catch {
    throw noVerificable('el stdin no es JSON valido');
  }
  return nombreDeProgramArguments(arreglo);
}

/** Un archivo regular (no enlace, no carpeta) de tamano acotado, ya interpretado como JSON. */
function leerJson(ruta, etiqueta) {
  try {
    const info = lstatSync(ruta);
    if (!info.isFile() || info.size > TOPE_ARCHIVO_BYTES) throw new Error('no regular');
    return JSON.parse(readFileSync(ruta, 'utf8'));
  } catch {
    throw noVerificable(`no se pudo leer o interpretar ${etiqueta}`);
  }
}

/** Copia ordenada por nombre (AAAA-MM-DD.json): el dia mas reciente queda al final; no depende del orden del disco. */
export const ordenarDias = (nombres) => [...nombres].sort();

/** Rutas de los .json del historial, de la mas antigua a la mas reciente por NOMBRE. */
function archivosDelHistorial(carpeta) {
  try {
    const nombres = readdirSync(carpeta, { withFileTypes: true })
      .filter((e) => e.name.endsWith('.json'))
      .map((e) => {
        if (!e.isFile()) throw new Error('no regular');
        return e.name;
      });
    return ordenarDias(nombres).map((nombre) => `${carpeta}/${nombre}`);
  } catch {
    throw noVerificable('no se pudo leer la carpeta del historial');
  }
}

/**
 * Primer evento `foto` de GET /eventos en 127.0.0.1:puerto, ya interpretado. Mensajes de error fijos.
 * @param {{puerto: number, plazoMs?: number}} opciones
 * @returns {Promise<unknown>}
 */
export function leerPrimeraFoto({ puerto, plazoMs = PLAZO_SSE_MS }) {
  return new Promise((resolve, reject) => {
    let terminado = false;
    let peticion = null;
    const cerrar = (fn, valor) => {
      if (terminado) return;
      terminado = true;
      clearTimeout(plazo);
      peticion?.destroy();
      fn(valor);
    };
    const fallo = (mensaje) => cerrar(reject, noVerificable(mensaje));
    const plazo = setTimeout(() => fallo('el flujo de eventos no dio una foto a tiempo'), plazoMs);
    peticion = http.get({ host: HOST_LOCAL, port: puerto, path: RUTA_EVENTOS, headers: { Accept: 'text/event-stream' }, agent: false }, (res) => {
      if (res.statusCode !== 200) { fallo('el flujo de eventos no respondio 200'); return; }
      res.setEncoding('utf8');
      let resto = '';
      let bytes = 0;
      res.on('data', (trozo) => {
        bytes += trozo.length;
        if (bytes > TOPE_SSE_BYTES) { fallo('el flujo de eventos es demasiado grande'); return; }
        const bloques = `${resto}${trozo}`.replaceAll('\r\n', '\n').split('\n\n');
        resto = bloques.pop() ?? '';
        for (const bloque of bloques) {
          const lineas = bloque.split('\n');
          if (!lineas.includes('event: foto')) continue;
          const datos = lineas.filter((l) => l.startsWith('data: ')).map((l) => l.slice('data: '.length)).join('\n');
          try {
            cerrar(resolve, JSON.parse(datos));
          } catch {
            fallo('el evento foto no es JSON');
          }
          return;
        }
      });
      res.on('end', () => fallo('el flujo de eventos cerro sin una foto'));
      res.on('error', () => fallo('el flujo de eventos se corto'));
    });
    peticion.on('error', () => fallo('no se pudo conectar al flujo de eventos'));
  });
}

/** @returns {{entrega: string, estado: string, puerto: number|null}} lanza ErrorSalida(64) */
function leerArgumentos(argv) {
  const uso = () => new ErrorSalida(SALIDA_USO, USO);
  const valores = new Map();
  for (let i = 0; i < argv.length; i += 2) {
    const opcion = argv[i];
    const valor = argv[i + 1];
    if (!['--entrega', '--estado', '--puerto'].includes(opcion) || valores.has(opcion)) throw uso();
    if (typeof valor !== 'string' || valor === '' || valor.startsWith('--')) throw uso();
    valores.set(opcion, valor);
  }
  if (!valores.has('--entrega') || !valores.has('--estado')) throw uso();
  const crudo = valores.get('--puerto');
  if (crudo !== undefined && (!PUERTO_VALIDO.test(crudo) || Number(crudo) > PUERTO_MAX)) throw uso();
  return { entrega: valores.get('--entrega'), estado: valores.get('--estado'), puerto: crudo === undefined ? null : Number(crudo) };
}

/**
 * @param {string[]} argv
 * @returns {Promise<{codigo: number, salida: string}>} `salida` solo lleva lineas fijas con numeros
 */
export async function verificar(argv) {
  const { entrega, estado, puerto } = leerArgumentos(argv);
  const literal = interpretarStdin(await leerStdin());
  if (!nombreDuenoValido(literal)) throw noVerificable('el literal de --nombre-dueno no es valido');
  const nombre = plegarTexto(literal);
  const control = plegarTexto(REEMPLAZO);
  const leidos = { foto: leerJson(`${entrega}/foto.json`, 'foto.json'), monitor: leerJson(`${entrega}/monitor.json`, 'monitor.json') };
  const dias = archivosDelHistorial(`${estado}/historial`).map((r) => leerJson(r, 'un archivo del historial'));
  const historial = dias.slice(-1);
  const anteriores = dias.slice(0, -1);
  const eventos = puerto === null ? null : await leerPrimeraFoto({ puerto });
  const cuentas = {
    foto: contarEn(leidos.foto, nombre),
    monitor: contarEn(leidos.monitor, nombre),
    historial: historial.reduce((suma, d) => suma + contarEn(d, nombre), 0),
    anterior: anteriores.reduce((suma, d) => suma + contarEn(d, nombre), 0),
    eventos: eventos === null ? null : contarEn(eventos, nombre),
  };
  const direccion = [leidos.foto, leidos.monitor, ...dias, ...(eventos === null ? [] : [eventos])].reduce((suma, d) => suma + contarEn(d, control), 0);
  const lineas = [
    `foto.json: ${cuentas.foto}`,
    `monitor.json: ${cuentas.monitor}`,
    `historial: ${cuentas.historial} (${historial.length} archivos)`,
    `historial-anterior: ${cuentas.anterior} (${anteriores.length} archivos)`,
    ...(cuentas.eventos === null ? [] : [`eventos: ${cuentas.eventos}`]),
    `${REEMPLAZO}: ${direccion}`,
  ];
  const total = cuentas.foto + cuentas.monitor + cuentas.historial + (cuentas.eventos ?? 0);
  return { codigo: total === 0 ? 0 : SALIDA_APARICIONES, salida: `${lineas.join('\n')}\n` };
}

async function principal(argv) {
  try {
    const { codigo, salida } = await verificar(argv);
    process.stdout.write(salida);
    process.exitCode = codigo;
  } catch (error) {
    // Solo mensajes fijos de ErrorSalida: el de cualquier otra excepcion podria traer un trozo del texto leido.
    const fijo = error instanceof ErrorSalida;
    process.stderr.write(`${fijo ? error.message : 'error: fallo interno'}\n`);
    process.exitCode = fijo ? error.codigo : SALIDA_NO_VERIFICABLE;
  }
}

function esElPrograma() {
  try {
    return process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (esElPrograma()) {
  process.on('uncaughtException', () => {
    process.stderr.write('error: fallo interno\n');
    process.exit(SALIDA_NO_VERIFICABLE);
  });
  principal(process.argv.slice(2));
}
