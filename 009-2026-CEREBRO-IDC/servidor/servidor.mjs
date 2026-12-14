// Servidor estático de producción de [009] Cerebro IDC. Solo 127.0.0.1; el túnel lo expone.
// Uso: node servidor/servidor.mjs --raiz <carpeta absoluta> --puerto <n> --acceso <archivo absoluto>
import { createServer } from 'node:http';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { leerArchivo, resolverRaiz } from './archivo.mjs';
import { cargarAcceso, crearVerificador } from './acceso.mjs';
import { cargarEncabezados } from './encabezados.mjs';
import { segmentosSeguros, tipoDe } from './ruta.mjs';
import {
  ESTADOS, FOTO, FRASES, LOOPBACK, MAX_CONEXIONES, PUERTO_MAX, PUERTO_MIN, REALM_BASIC, TEXTOS, TIEMPO_SOCKET, TIEMPOS, TIPO_ERROR, TOPE_ENCABEZADOS,
} from './constantes.mjs';

const METODOS = new Set(['GET', 'HEAD']);
const CODIGO_ERROR_CLIENTE = Object.freeze({
  ERR_HTTP_REQUEST_TIMEOUT: ESTADOS.TIEMPO_AGOTADO,
  HPE_HEADER_OVERFLOW: ESTADOS.ENCABEZADOS_GRANDES,
});

/** Encabezados de una respuesta: los de seguridad, el caché y los propios del cuerpo. */
function armarEncabezados(contexto, { cache, tipo, largo, extra }) {
  return { ...contexto.encabezados, 'Cache-Control': cache, 'Content-Type': tipo, 'Content-Length': String(largo), ...extra };
}

function responder(res, contexto, r) {
  const { estado, cuerpo, tipo, cache = 'no-store', extra = {}, esHead = false } = r;
  res.writeHead(estado, armarEncabezados(contexto, { cache, tipo, largo: cuerpo.length, extra }));
  res.end(esHead ? undefined : cuerpo);
}

function responderError(res, contexto, estado, esHead, extra = {}) {
  responder(res, contexto, { estado, cuerpo: Buffer.from(TEXTOS[estado]), tipo: TIPO_ERROR, esHead, extra });
}

/** Respuesta de error escrita directo al socket (peticiones que Node rechaza antes de crear `res`). */
function errorDeSocket(contexto, socket, estado) {
  if (!socket.writable) return socket.destroy();
  const cuerpo = Buffer.from(TEXTOS[estado]);
  const cabeza = Object.entries(armarEncabezados(contexto, { cache: 'no-store', tipo: TIPO_ERROR, largo: cuerpo.length, extra: { Connection: 'close' } }))
    .map(([n, v]) => `${n}: ${v}\r\n`).join('');
  return socket.end(Buffer.concat([Buffer.from(`HTTP/1.1 ${estado} ${FRASES[estado]}\r\n${cabeza}\r\n`), cuerpo]));
}

/** La autenticación va antes que el método y la ruta. Devuelve true si ya respondió (401 o 429). */
async function rechazarSinAcceso(contexto, req, res, esHead) {
  const estado = await contexto.verificar(req.headers.authorization);
  if (estado === ESTADOS.OK) return false;
  const extra = estado === ESTADOS.NO_AUTORIZADO ? { 'WWW-Authenticate': REALM_BASIC } : {};
  responderError(res, contexto, estado, esHead, extra);
  return true;
}

async function atender(contexto, req, res) {
  const esHead = req.method === 'HEAD';
  if (await rechazarSinAcceso(contexto, req, res, esHead)) return undefined;
  if (!METODOS.has(req.method)) return responderError(res, contexto, ESTADOS.METODO_NO_PERMITIDO, false, { Allow: 'GET, HEAD' });
  const segmentos = segmentosSeguros(req.url);
  const tipo = segmentos === null ? null : tipoDe(segmentos);
  if (tipo === null) return responderError(res, contexto, ESTADOS.NO_ENCONTRADO, esHead);
  const datos = await leerArchivo(contexto.raizReal, segmentos);
  if (datos === null) return responderError(res, contexto, ESTADOS.NO_ENCONTRADO, esHead);
  const cache = segmentos.length === 1 && segmentos[0] === FOTO ? 'no-store' : 'no-cache';
  return responder(res, contexto, { estado: ESTADOS.OK, cuerpo: datos, tipo, cache, esHead });
}

function alFallar(res, contexto, esHead) {
  process.stderr.write('error interno\n');
  if (res.headersSent) return res.destroy();
  return responderError(res, contexto, ESTADOS.ERROR_INTERNO, esHead);
}

/**
 * Arranca el servidor en 127.0.0.1 (fijo).
 * @param {{raiz: string, puerto: number, acceso: string, rutaEncabezados?: string | URL, tiempos?: object}} opciones
 * @returns {Promise<import('node:http').Server>}
 */
export async function arrancar({ raiz, puerto, acceso, rutaEncabezados, tiempos = {}, maxConexiones = MAX_CONEXIONES, limite = {} }) {
  if (!Number.isInteger(puerto) || puerto < 0 || (puerto !== 0 && (puerto < PUERTO_MIN || puerto > PUERTO_MAX))) {
    throw new Error('puerto inválido');
  }
  const contexto = {
    raizReal: await resolverRaiz(raiz),
    encabezados: await cargarEncabezados(rutaEncabezados),
    verificar: crearVerificador(await cargarAcceso(acceso), limite),
  };
  const { socketTimeout = TIEMPO_SOCKET, ...config } = { ...TIEMPOS, ...tiempos };
  const servidor = createServer({ maxHeaderSize: TOPE_ENCABEZADOS, connectionsCheckingInterval: config.connectionsCheckingInterval, ...config }, (req, res) => {
    res.sendDate = false;
    atender(contexto, req, res).catch(() => alFallar(res, contexto, req.method === 'HEAD'));
  });
  servidor.maxConnections = maxConexiones;
  servidor.setTimeout(socketTimeout);
  servidor.on('clientError', (error, socket) => errorDeSocket(contexto, socket, CODIGO_ERROR_CLIENTE[error.code] ?? ESTADOS.SOLICITUD_INVALIDA));
  await new Promise((resolver, rechazar) => {
    servidor.once('error', rechazar);
    servidor.listen({ port: puerto, host: LOOPBACK }, () => { servidor.off('error', rechazar); resolver(); });
  });
  return servidor;
}

/** Cierra el servidor y todas sus conexiones. */
export function cerrar(servidor) {
  return new Promise((resolver) => {
    servidor.close(() => resolver());
    servidor.closeAllConnections();
  });
}

const OPCIONES = ['--raiz', '--puerto', '--acceso'];

/** Lee `--raiz <ruta> --puerto <n> --acceso <ruta>`: lista cerrada, sin `=`, sin repetir. Devuelve null si no sirve. */
export function leerOpciones(argv) {
  if (argv.length !== OPCIONES.length * 2) return null;
  const valores = new Map();
  for (let i = 0; i < argv.length; i += 2) {
    const [nombre, valor] = [argv[i], argv[i + 1]];
    if (!OPCIONES.includes(nombre) || valores.has(nombre) || valor.startsWith('--')) return null;
    valores.set(nombre, valor);
  }
  const texto = valores.get('--puerto');
  const puerto = /^[1-9][0-9]{3,4}$/.test(texto) ? Number(texto) : NaN;
  if (!(puerto >= PUERTO_MIN && puerto <= PUERTO_MAX)) return null;
  return { raiz: valores.get('--raiz'), puerto, acceso: valores.get('--acceso') };
}

const USO = 'uso: node servidor/servidor.mjs --raiz <carpeta absoluta> --puerto <n> --acceso <archivo absoluto>';

async function principal() {
  const opciones = leerOpciones(process.argv.slice(2));
  if (opciones === null) {
    process.stderr.write(`${USO}\n`);
    process.exit(2);
  }
  try {
    const servidor = await arrancar(opciones);
    process.stdout.write(`escuchando en ${LOOPBACK}:${servidor.address().port}\n`);
    for (const senal of ['SIGTERM', 'SIGINT']) process.on(senal, () => cerrar(servidor).then(() => process.exit(0)));
  } catch {
    process.stderr.write('no pudo arrancar\n');
    process.exit(1);
  }
}

function esProgramaPrincipal() {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (esProgramaPrincipal()) await principal();
