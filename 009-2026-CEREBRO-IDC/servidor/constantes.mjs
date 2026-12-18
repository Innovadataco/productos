// Constantes del servidor de producción de 009. Único módulo con números: el resto las nombra.
import { TAMANO_MAX_BYTES } from '../sitio/esquema/esquema.mjs';

const SEGUNDO = 1000;
const KIB = 1024;

export const LOOPBACK = '127.0.0.1';
export const PUERTO_MIN = 1024;
export const PUERTO_MAX = 65535;

/**
 * Tiempos límite (ms). El corredor de conexiones revisa cada `connectionsCheckingInterval`.
 * Orden exigido por Node: keepAliveTimeout < headersTimeout <= requestTimeout.
 */
export const TIEMPOS = Object.freeze({
  requestTimeout: 10 * SEGUNDO,
  headersTimeout: 6 * SEGUNDO,
  keepAliveTimeout: 5 * SEGUNDO,
  connectionsCheckingInterval: 1 * SEGUNDO,
});

export const TOPE_ARCHIVO = 256 * KIB;
/** Tope de `foto.json`: el del esquema, sin repetir el número. */
export const TOPE_FOTO = TAMANO_MAX_BYTES;
export const TOPE_ENCABEZADOS = 8 * KIB;

export const ESTADOS = Object.freeze({
  OK: 200,
  VER_OTRO: 303,
  SOLICITUD_INVALIDA: 400,
  NO_AUTORIZADO: 401,
  PROHIBIDO: 403,
  NO_ENCONTRADO: 404,
  METODO_NO_PERMITIDO: 405,
  TIEMPO_AGOTADO: 408,
  CUERPO_GRANDE: 413,
  DEMASIADOS: 429,
  ENCABEZADOS_GRANDES: 431,
  ERROR_INTERNO: 500,
  NO_DISPONIBLE: 503,
});

/** Cuerpos de error mínimos: el texto del código y nada más. */
export const TEXTOS = Object.freeze({
  [ESTADOS.SOLICITUD_INVALIDA]: 'Solicitud inválida',
  [ESTADOS.NO_AUTORIZADO]: 'No autorizado',
  [ESTADOS.PROHIBIDO]: 'Prohibido',
  [ESTADOS.CUERPO_GRANDE]: 'Cuerpo demasiado grande',
  [ESTADOS.DEMASIADOS]: 'Demasiados intentos',
  [ESTADOS.NO_ENCONTRADO]: 'No encontrado',
  [ESTADOS.METODO_NO_PERMITIDO]: 'Método no permitido',
  [ESTADOS.TIEMPO_AGOTADO]: 'Tiempo agotado',
  [ESTADOS.ENCABEZADOS_GRANDES]: 'Encabezados demasiado grandes',
  [ESTADOS.ERROR_INTERNO]: 'Error interno',
  [ESTADOS.NO_DISPONIBLE]: 'No disponible',
});

export const FRASES = Object.freeze({
  [ESTADOS.SOLICITUD_INVALIDA]: 'Bad Request',
  [ESTADOS.TIEMPO_AGOTADO]: 'Request Timeout',
  [ESTADOS.ENCABEZADOS_GRANDES]: 'Request Header Fields Too Large',
});

const UTF8 = '; charset=utf-8';
/** MIME de lista cerrada, por extensión exacta (en minúsculas). */
export const MIME = new Map([
  ['.html', `text/html${UTF8}`],
  ['.mjs', `text/javascript${UTF8}`],
  ['.js', `text/javascript${UTF8}`],
  ['.css', `text/css${UTF8}`],
  ['.json', `application/json${UTF8}`],
]);
export const TIPO_ERROR = `text/plain${UTF8}`;
export const SUFIJOS_PROHIBIDOS = Object.freeze(['~', '.tmp', '.map', '.swp']);
/** Archivo que sirve `/`: el Home. index.html (Control de operacion) y monitor.html (Mapa vivo) salen por su ruta. */
export const INDICE = 'home.html';
export const FOTO = 'foto.json';

/** Flujo de eventos (SSE): ruta, tipo, tope de clientes y tiempos (ms). */
export const RUTA_EVENTOS = '/eventos';
export const TIPO_EVENTOS = `text/event-stream${UTF8}`;
export const TOPE_CLIENTES_EVENTOS = 10;
export const PING_MS = 15 * SEGUNDO;
export const REVISION_FOTO_MS = 1 * SEGUNDO;
export const ANTIRREBOTE_FOTO_MS = 50;
export const PLAZO_VACIADO_MS = 15 * SEGUNDO;

export const NOMBRES_ENCABEZADOS = Object.freeze([
  'Content-Security-Policy',
  'X-Frame-Options',
  'Referrer-Policy',
  'X-Content-Type-Options',
  'X-Robots-Tag',
  'Strict-Transport-Security',
]);

export const MAX_CONEXIONES = 200;
/** Peticiones por conexión keep-alive: la última lleva `Connection: close`. El flujo SSE es una sola petición. */
export const MAX_PETICIONES_POR_CONEXION = 100;
export const TIEMPO_SOCKET = 30 * SEGUNDO;

/** Sesión por cookie: vencimiento absoluto, tope de sesiones vivas, cuerpo del login y su tiempo límite. */
export const SESION = Object.freeze({
  cookie: '__Host-cerebro',
  vigenciaMs: 12 * 60 * 60 * SEGUNDO,
  tope: 20,
  bytesAleatorios: 32,
  cuerpoMax: 2 * KIB,
  tiempoCuerpoMs: 5 * SEGUNDO,
});
export const TEXTO_FALLO = 'Usuario o clave incorrectos';
export const TEXTO_BLOQUEO = 'Demasiados intentos. Espere un minuto';
/** Línea fija que se imprime al arrancar con `--login no`: sin datos. */
export const TEXTO_SIN_LOGIN = 'aviso: servidor sin login (modo temporal autorizado)';

/** Tope global de fallos: máximo de fallos por ventana; el siguiente intento recibe 429 sin scrypt. */
export const LIMITE_FALLOS = Object.freeze({ maxFallos: 10, ventanaMs: 60 * SEGUNDO });

/** Formato y parámetros del archivo de acceso `usuario:scrypt$N$r$p$sal$hash`. */
export const ACCESO = Object.freeze({
  porOmision: Object.freeze({ N: 2 ** 15, r: 8, p: 1 }),
  log2NMin: 14,
  log2NMax: 20,
  rMin: 1,
  rMax: 32,
  pMin: 1,
  pMax: 16,
  salMin: 16,
  hashMin: 32,
  bytesMax: 1024,
  salNueva: 16,
  hashNuevo: 32,
  tope: 4 * KIB,
  usuario: /^[a-z0-9._-]{3,32}$/,
  claveMin: 12,
  usuarioDadoMax: 256,
  claveDadaMax: 1024,
});
