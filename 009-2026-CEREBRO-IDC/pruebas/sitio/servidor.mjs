// @ts-check
/**
 * Servidor estático de pruebas para la página (F3).
 * - Solo 127.0.0.1, puerto elegido por el sistema; lo abre y lo cierra la propia prueba.
 * - Solo GET y HEAD; MIME de lista cerrada; el archivo se resuelve con `realpath` dentro de `sitio/`.
 * - Aplica a cada respuesta los encabezados del mismo `sitio/_headers` que se publica.
 * - `/foto.json` sale de un proveedor controlado por la prueba: nunca de disco.
 * - `/eventos` (SSE) sale de otro proveedor; sin él da 404, como el servidor del PR 1 (sin SSE).
 * - `esquema/` (F2) se sirve como cualquier archivo de `sitio/`: el validador es el real.
 */
import { createServer } from 'node:http';
import { readFile, realpath, stat } from 'node:fs/promises';
import { setTimeout as esperar } from 'node:timers/promises';
import { extname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tablaCongelada } from '../../sitio/app/textos.mjs';
import { NOMBRE_HTML } from './nombre-html.mjs';

const RAIZ_POR_OMISION = fileURLToPath(new URL('../../sitio/', import.meta.url));
/**
 * OJO: el servidor real sirve `home.html` en `/` (INDICE de servidor/constantes.mjs). Este arnes conserva `index.html` por omision
 * para los e2e de la consola, que piden `/`; las pruebas del Home y de la barra abren el servidor con `indice: 'home.html'`
 * (ver `conTableros` en e2e/tableros-apoyo.mjs) para reproducir al real.
 */
const INDICE_POR_OMISION = 'index.html';
const METODOS_ADMITIDOS = new Set(['GET', 'HEAD']);
const UTF8 = '; charset=utf-8';
/** Sustituto mínimo de /login (el real es de servidor/): solo para comprobar a dónde va la página. */
const PAGINA_LOGIN = '<!doctype html><html lang="es"><title>Entrar</title><p>Entrar</p></html>';

/** MIME de lista cerrada, por extensión exacta. */
const MIME = tablaCongelada([
  ['.html', `text/html${UTF8}`],
  ['.mjs', `text/javascript${UTF8}`],
  ['.css', `text/css${UTF8}`],
]);

/**
 * Lee el texto de `_headers`: una sola regla `/*` con encabezados `  Nombre: valor`, sin repetir.
 * @param {string} texto
 * @returns {ReadonlyMap<string, string>}
 */
export function leerEncabezados(texto) {
  const lineas = texto.split('\n').filter((l) => l.trim() !== '');
  if (lineas.length < 2 || lineas[0] !== '/*') throw new Error('_headers: se espera una sola regla /*');
  const vistos = new Set();
  const entradas = lineas.slice(1).map((linea) => {
    const m = /^ {2}([A-Za-z][A-Za-z0-9-]*): (.+)$/.exec(linea);
    if (m === null) throw new Error('_headers: línea de encabezado inválida');
    const clave = m[1].toLowerCase();
    if (vistos.has(clave)) throw new Error('_headers: encabezado repetido');
    vistos.add(clave);
    return /** @type {const} */ ([m[1], m[2]]);
  });
  return tablaCongelada(entradas);
}

/**
 * Parte la ruta cruda en segmentos seguros, o devuelve null si algo huele a escape.
 * @param {string | undefined} urlCruda
 * @returns {string[] | null}
 */
export function segmentosSeguros(urlCruda) {
  const ruta = (urlCruda ?? '').split(/[?#]/, 1)[0];
  if (!ruta.startsWith('/')) return null;
  const crudos = ruta.slice(1).split('/');
  const segmentos = [];
  for (const [i, crudo] of crudos.entries()) {
    let s;
    try { s = decodeURIComponent(crudo); } catch { return null; }
    const esUltimo = i === crudos.length - 1;
    if (/[/\\\u0000-\u001f]/.test(s) || s === '.' || s === '..') return null;
    if (s === '' && !esUltimo) return null;
    segmentos.push(s);
  }
  return segmentos;
}

/**
 * @param {import('node:http').ServerResponse} res
 * @param {ReadonlyMap<string, string>} encabezados
 * @param {{estado: number, cuerpo?: string | Buffer, tipo?: string, metodo?: string, extra?: Record<string, string>}} r
 */
function responder(res, encabezados, { estado, cuerpo = '', tipo, metodo, extra }) {
  const bytes = Buffer.from(cuerpo);
  res.writeHead(estado, {
    ...Object.fromEntries(encabezados),
    'Cache-Control': 'no-store',
    Vary: 'Cookie',
    ...(tipo ? { 'Content-Type': tipo } : {}),
    'Content-Length': String(bytes.length),
    ...extra,
  });
  res.end(metodo === 'HEAD' ? undefined : bytes);
}

/**
 * Archivo estático de `sitio/`, o null si no existe, sale de la raíz o no es de la lista.
 * @param {string} raizReal
 * @param {string[]} segmentos
 * @param {string} indice archivo que sirve `/`
 * @returns {Promise<{cuerpo: Buffer, tipo: string} | null>}
 */
async function leerEstatico(raizReal, segmentos, indice) {
  const destino = segmentos.at(-1) === '' ? [...segmentos.slice(0, -1), indice] : segmentos;
  const tipo = MIME.get(extname(destino.at(-1) ?? ''));
  if (tipo === undefined || (segmentos.length > 1 && segmentos.at(-1) === '')) return null;
  try {
    const real = await realpath(join(raizReal, ...destino));
    if (!real.startsWith(raizReal + sep) || !(await stat(real)).isFile()) return null;
    return { cuerpo: await readFile(real), tipo };
  } catch {
    return null;
  }
}

/**
 * @param {Function | undefined} proveedor
 * @returns {Promise<{estado: number, cuerpo: string} | null>} null si falla o no hay proveedor válido
 */
async function respuestaDeFoto(proveedor) {
  if (typeof proveedor !== 'function') return { estado: 404, cuerpo: '' };
  try {
    const r = await proveedor();
    if (r?.demoraMs > 0) await esperar(r.demoraMs);
    const valido = Number.isInteger(r?.estado) && r.estado >= 100 && r.estado <= 599;
    return valido ? { estado: r.estado, cuerpo: String(r.cuerpo ?? '') } : null;
  } catch {
    return null;
  }
}

/**
 * Abre el flujo de `/eventos`: escribe los trozos y deja la conexión abierta hasta que la cierre el cliente.
 * @param {import('node:http').ServerResponse} res
 * @param {ReadonlyMap<string, string>} encabezados
 * @param {Function | undefined} proveedor `() => {estado, trozos?: string[]}`
 */
async function responderEventos(res, encabezados, proveedor) {
  /** @type {any} */
  let r = { estado: 404 };
  try { if (typeof proveedor === 'function') r = await proveedor(); } catch { r = { estado: 500 }; }
  if (r?.estado !== 200) return responder(res, encabezados, { estado: Number.isInteger(r?.estado) ? r.estado : 500 });
  res.writeHead(200, { ...Object.fromEntries(encabezados), 'Cache-Control': 'no-store', 'Content-Type': `text/event-stream${UTF8}` });
  for (const trozo of r.trozos ?? []) res.write(trozo);
  return undefined;
}

/**
 * @param {string} raiz
 * @param {{encabezados?: ReadonlyMap<string, string>}} opciones
 * @returns {Promise<ReadonlyMap<string, string>>}
 */
async function cargarEncabezados(raiz, opciones) {
  return opciones.encabezados ?? leerEncabezados(await readFile(join(raiz, '_headers'), 'utf8'));
}

/**
 * Levanta el servidor. `opciones.raiz`: carpeta a servir; `opciones.foto`: proveedor de `/foto.json`
 * (`() => {estado, cuerpo, demoraMs?}`); `opciones.eventos`: proveedor de `/eventos` (`() => {estado, trozos?}`);
 * `opciones.indice`: archivo que sirve `/` (por omision `index.html`; el servidor real sirve `home.html`);
 * `opciones.encabezados`: sustituye a `_headers`; `opciones.monitor`: proveedor de `/monitor.json` (mismo formato que `foto`; sin él da 404).
 * @param {{raiz?: string, indice?: string, foto?: Function, monitor?: Function, eventos?: Function, encabezados?: ReadonlyMap<string, string>}} [opciones]
 * @returns {Promise<{url: string, puerto: number, cerrar: () => Promise<void>}>}
 */
export async function iniciarServidor(opciones = {}) {
  const raiz = opciones.raiz ?? RAIZ_POR_OMISION;
  const indice = opciones.indice === undefined ? INDICE_POR_OMISION : opciones.indice;
  if (typeof indice !== 'string' || !NOMBRE_HTML.test(indice)) throw new Error('indice: se espera el nombre de un .html simple');
  const raizReal = await realpath(raiz);
  const encabezados = await cargarEncabezados(raizReal, opciones);
  let puerto = 0;
  const atender = async (/** @type {import('node:http').IncomingMessage} */ req, /** @type {import('node:http').ServerResponse} */ res) => {
    const metodo = req.method ?? '';
    const base = { metodo };
    const hostsValidos = [`127.0.0.1:${puerto}`, `localhost:${puerto}`];
    if (!hostsValidos.includes(req.headers.host ?? '')) return responder(res, encabezados, { ...base, estado: 421 });
    const ruta = (req.url ?? '').split(/[?#]/, 1)[0];
    if (metodo === 'POST' && ruta === '/logout') return responder(res, encabezados, { ...base, estado: 303, extra: { Location: '/login' } });
    if (metodo === 'GET' && ruta === '/login') return responder(res, encabezados, { ...base, estado: 200, cuerpo: PAGINA_LOGIN, tipo: `text/html${UTF8}` });
    if (!METODOS_ADMITIDOS.has(metodo)) return responder(res, encabezados, { ...base, estado: 405, extra: { Allow: 'GET, HEAD' } });
    const segmentos = segmentosSeguros(req.url);
    if (segmentos === null) return responder(res, encabezados, { ...base, estado: 404 });
    return responderRuta(res, encabezados, { ...base, segmentos, raizReal, indice, foto: opciones.foto, monitor: opciones.monitor, eventos: opciones.eventos });
  };
  const servidor = createServer((req, res) => { atender(req, res).catch(() => { if (!res.headersSent) responder(res, encabezados, { estado: 500 }); }); });
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', () => ok(undefined)));
  puerto = /** @type {import('node:net').AddressInfo} */ (servidor.address()).port;
  return {
    url: `http://127.0.0.1:${puerto}`,
    puerto,
    cerrar: () => new Promise((ok) => { servidor.close(() => ok(undefined)); servidor.closeAllConnections(); }),
  };
}

/**
 * @param {import('node:http').ServerResponse} res
 * @param {ReadonlyMap<string, string>} encabezados
 * @param {{metodo: string, segmentos: string[], raizReal: string, indice: string, foto?: Function, monitor?: Function, eventos?: Function}} c
 */
async function responderRuta(res, encabezados, { metodo, segmentos, raizReal, indice, foto, monitor, eventos }) {
  const [primero] = segmentos;
  if (segmentos.length === 1 && primero === 'eventos') return responderEventos(res, encabezados, eventos);
  if (segmentos.length === 1 && (primero === 'foto.json' || primero === 'monitor.json')) {
    const r = await respuestaDeFoto(primero === 'foto.json' ? foto : monitor);
    return responder(res, encabezados, { metodo, estado: r?.estado ?? 500, cuerpo: r?.cuerpo, tipo: `application/json${UTF8}` });
  }
  const archivo = await leerEstatico(raizReal, segmentos, indice);
  if (archivo === null) return responder(res, encabezados, { metodo, estado: 404 });
  return responder(res, encabezados, { metodo, estado: 200, ...archivo });
}
