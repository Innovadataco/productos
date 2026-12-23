// Servidor estático de producción de [009] Cerebro IDC. Solo 127.0.0.1; el túnel lo expone.
// Uso: node servidor/servidor.mjs --raiz <carpeta absoluta> --puerto <n> --acceso <archivo absoluto> [--login si|no]
import { createServer } from 'node:http';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { leerArchivo, resolverRaiz } from './archivo.mjs';
import { validarFoto } from '../sitio/esquema/validar.mjs';
import { cargarAcceso, crearVerificador } from './acceso.mjs';
import { leerSesion } from './cookie.mjs';
import { cerrarSesion, iniciarSesion } from './login.mjs';
import { PAGINA_CON_BOTON, quitarBotonSalir } from './boton-salir.mjs';
import { armarEncabezados, redirigir, responder, responderError, responderFormulario } from './respuesta.mjs';
import { crearCanal } from './canal.mjs';
import { crearSesiones } from './sesiones.mjs';
import { cargarEncabezados } from './encabezados.mjs';
import { segmentosSeguros, tipoDe } from './ruta.mjs';
import { crearVigilante, leerFoto } from './vigilar-foto.mjs';
import {
  ESTADOS, FOTO, FRASES, LOOPBACK, MAX_CONEXIONES, MAX_PETICIONES_POR_CONEXION, PUERTO_MAX, PUERTO_MIN, RUTA_EVENTOS, SESION, TEXTO_SIN_LOGIN, TEXTOS, TIEMPO_SOCKET, TIEMPOS, TIPO_ERROR, TOPE_ARCHIVO, TOPE_ENCABEZADOS, TOPE_FOTO,
} from './constantes.mjs';

const METODOS = new Set(['GET', 'HEAD']);
const CODIGO_ERROR_CLIENTE = Object.freeze({
  ERR_HTTP_REQUEST_TIMEOUT: ESTADOS.TIEMPO_AGOTADO,
  HPE_HEADER_OVERFLOW: ESTADOS.ENCABEZADOS_GRANDES,
});

/** Respuesta de error escrita directo al socket (peticiones que Node rechaza antes de crear `res`). */
function errorDeSocket(contexto, socket, estado) {
  if (!socket.writable) return socket.destroy();
  const cuerpo = Buffer.from(TEXTOS[estado]);
  const cabeza = Object.entries(armarEncabezados(contexto, { tipo: TIPO_ERROR, largo: cuerpo.length, extra: { Connection: 'close' } }))
    .map(([n, v]) => `${n}: ${v}\r\n`).join('');
  return socket.end(Buffer.concat([Buffer.from(`HTTP/1.1 ${estado} ${FRASES[estado]}\r\n${cabeza}\r\n`), cuerpo]));
}

const rutaDe = (url) => (url ?? '').split(/[?#]/, 1)[0];
const esNavegacion = (req) => req.method === 'GET' && (req.headers.accept ?? '').includes('text/html');

/** Sin sesión solo se sirven GET /login y POST /login; una navegación va a /login y lo demás da 401. */
function sinSesion(contexto, req, res, ruta) {
  if (ruta === '/login' && req.method === 'GET') return responderFormulario(res, contexto, ESTADOS.OK);
  if (esNavegacion(req)) return redirigir(res, contexto, '/login');
  return responderError(res, contexto, ESTADOS.NO_AUTORIZADO, req.method === 'HEAD');
}

/** GET /eventos (flujo SSE, ya con sesión o en modo abierto); cualquier otro método da 405 con `Allow: GET`. */
function atenderEventos(contexto, req, res) {
  if (req.method !== 'GET') return responderError(res, contexto, ESTADOS.METODO_NO_PERMITIDO, false, { Allow: 'GET' });
  return contexto.canal.conectar(req, res, leerSesion(req.headers.cookie));
}

async function atender(contexto, req, res) {
  const esHead = req.method === 'HEAD';
  const ruta = rutaDe(req.url);
  if (req.method === 'POST' && ruta === '/login') return iniciarSesion(contexto, req, res);
  if (req.method === 'POST' && ruta === '/logout') return cerrarSesion(contexto, req, res);
  if (!contexto.abierto && !contexto.sesiones.existe(leerSesion(req.headers.cookie))) return sinSesion(contexto, req, res, ruta);
  if (ruta === '/login' && req.method === 'GET') return redirigir(res, contexto, '/');
  if (ruta === RUTA_EVENTOS) return atenderEventos(contexto, req, res);
  if (!METODOS.has(req.method)) return responderError(res, contexto, ESTADOS.METODO_NO_PERMITIDO, false, { Allow: 'GET, HEAD' });
  const segmentos = segmentosSeguros(req.url);
  const tipo = segmentos === null ? null : tipoDe(segmentos);
  if (tipo === null) return responderError(res, contexto, ESTADOS.NO_ENCONTRADO, esHead);
  const esFoto = segmentos.length === 1 && segmentos[0] === FOTO;
  const datos = await leerArchivo(contexto.raizReal, segmentos, esFoto ? TOPE_FOTO : TOPE_ARCHIVO);
  if (datos === null) return responderError(res, contexto, ESTADOS.NO_ENCONTRADO, esHead);
  const cuerpo = contexto.abierto && segmentos.join('/').toLowerCase() === PAGINA_CON_BOTON ? quitarBotonSalir(datos) : datos;
  return responder(res, contexto, { estado: ESTADOS.OK, cuerpo, tipo, esHead });
}

function alFallar(res, contexto, esHead) {
  process.stderr.write('error interno\n');
  if (res.headersSent) return res.destroy();
  return responderError(res, contexto, ESTADOS.ERROR_INTERNO, esHead);
}

/** El canal de eventos (queda en `contexto.canal`) y su vigilante de la foto, con lo inyectado por las pruebas. */
function armarFlujo(contexto, opcionesCanal, opcionesVigilante) {
  contexto.canal = crearCanal({
    contexto, leer: () => leerFoto(contexto.raizReal), validar: validarFoto, sesiones: contexto.sesiones, abierto: contexto.abierto, ...opcionesCanal,
  });
  return crearVigilante({ raizReal: contexto.raizReal, alCambiar: contexto.canal.revisar, ...opcionesVigilante });
}

/**
 * Arranca el servidor en 127.0.0.1 (fijo).
 * @param {{raiz: string, puerto: number, acceso: string, rutaEncabezados?: string | URL, tiempos?: object, reloj?: () => number, tiempoCuerpoMs?: number, abierto?: boolean, canal?: object, vigilante?: object}} opciones
 *   `abierto: true` (solo ese valor) salta el chequeo de sesión; `acceso` sigue siendo obligatorio y se carga igual.
 *   `canal` y `vigilante` inyectan lo del flujo de eventos (ping, tope, avisos; vigilante de carpeta y reloj) para las pruebas.
 *   El canal queda en `servidor.canal`.
 * @returns {Promise<import('node:http').Server>}
 */
export async function arrancar({ raiz, puerto, acceso, rutaEncabezados, tiempos = {}, maxConexiones = MAX_CONEXIONES, maxPeticionesPorConexion = MAX_PETICIONES_POR_CONEXION, limite = {}, reloj, tiempoCuerpoMs = SESION.tiempoCuerpoMs, abierto = false, canal: opcionesCanal = {}, vigilante: opcionesVigilante = {} }) {
  if (!Number.isInteger(puerto) || puerto < 0 || (puerto !== 0 && (puerto < PUERTO_MIN || puerto > PUERTO_MAX))) {
    throw new Error('puerto inválido');
  }
  const contexto = {
    raizReal: await resolverRaiz(raiz),
    encabezados: await cargarEncabezados(rutaEncabezados),
    verificar: crearVerificador(await cargarAcceso(acceso), limite),
    sesiones: crearSesiones({ ahora: reloj }),
    tiempoCuerpoMs,
    abierto: abierto === true,
  };
  const vigilante = armarFlujo(contexto, opcionesCanal, opcionesVigilante);
  const { socketTimeout = TIEMPO_SOCKET, ...config } = { ...TIEMPOS, ...tiempos };
  const servidor = createServer({ maxHeaderSize: TOPE_ENCABEZADOS, connectionsCheckingInterval: config.connectionsCheckingInterval, ...config }, (req, res) => {
    res.sendDate = false;
    atender(contexto, req, res).catch(() => alFallar(res, contexto, req.method === 'HEAD'));
  });
  servidor.maxConnections = maxConexiones;
  servidor.maxRequestsPerSocket = maxPeticionesPorConexion;
  servidor.setTimeout(socketTimeout);
  servidor.on('clientError', (error, socket) => errorDeSocket(contexto, socket, CODIGO_ERROR_CLIENTE[error.code] ?? ESTADOS.SOLICITUD_INVALIDA));
  servidor.canal = contexto.canal;
  servidor.on('close', () => { vigilante.detener(); contexto.canal.detener(); });
  try {
    await vigilante.revisar();
    await new Promise((resolver, rechazar) => {
      servidor.once('error', rechazar);
      servidor.listen({ port: puerto, host: LOOPBACK }, () => { servidor.off('error', rechazar); resolver(); });
    });
  } catch (error) {
    vigilante.detener();
    contexto.canal.detener();
    throw error;
  }
  return servidor;
}

/** Cierra el servidor y todas sus conexiones. */
export function cerrar(servidor) {
  return new Promise((resolver) => {
    servidor.close(() => resolver());
    servidor.closeAllConnections();
  });
}

const OBLIGATORIAS = ['--raiz', '--puerto', '--acceso'];
const PERMITIDAS = [...OBLIGATORIAS, '--login'];
const LARGO_MIN = OBLIGATORIAS.length * 2;
const LARGO_MAX = PERMITIDAS.length * 2;
const LOGIN = Object.freeze({ si: false, no: true });

/**
 * Lee `--raiz <ruta> --puerto <n> --acceso <ruta> [--login si|no]`: lista cerrada, sin `=`, sin repetir.
 * `abierto` es true solo con `--login no`. Devuelve null si no sirve.
 */
export function leerOpciones(argv) {
  if (argv.length % 2 !== 0 || argv.length < LARGO_MIN || argv.length > LARGO_MAX) return null;
  const valores = new Map();
  for (let i = 0; i < argv.length; i += 2) {
    const [nombre, valor] = [argv[i], argv[i + 1]];
    if (!PERMITIDAS.includes(nombre) || valores.has(nombre) || valor.startsWith('--')) return null;
    valores.set(nombre, valor);
  }
  if (!OBLIGATORIAS.every((nombre) => valores.has(nombre))) return null;
  const login = valores.get('--login') ?? 'si';
  if (!Object.hasOwn(LOGIN, login)) return null;
  const texto = valores.get('--puerto');
  const puerto = /^[1-9][0-9]{3,4}$/.test(texto) ? Number(texto) : NaN;
  if (!(puerto >= PUERTO_MIN && puerto <= PUERTO_MAX)) return null;
  return { raiz: valores.get('--raiz'), puerto, acceso: valores.get('--acceso'), abierto: LOGIN[login] };
}

const USO = 'uso: node servidor/servidor.mjs --raiz <carpeta absoluta> --puerto <n> --acceso <archivo absoluto> [--login si|no]';

async function principal() {
  const opciones = leerOpciones(process.argv.slice(2));
  if (opciones === null) {
    process.stderr.write(`${USO}\n`);
    process.exit(2);
  }
  try {
    const servidor = await arrancar(opciones);
    if (opciones.abierto) process.stdout.write(`${TEXTO_SIN_LOGIN}\n`);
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
