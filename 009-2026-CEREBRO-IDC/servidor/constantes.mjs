// Constantes del servidor de producción de 009. Único módulo con números: el resto las nombra.
const SEGUNDO = 1000;
const KIB = 1024;

export const LOOPBACK = '127.0.0.1';
export const PUERTO_MIN = 1024;
export const PUERTO_MAX = 65535;

/** Tiempos límite (ms). El corredor de conexiones revisa cada `connectionsCheckingInterval`. */
export const TIEMPOS = Object.freeze({
  requestTimeout: 10 * SEGUNDO,
  headersTimeout: 5 * SEGUNDO,
  keepAliveTimeout: 5 * SEGUNDO,
  connectionsCheckingInterval: 1 * SEGUNDO,
});

export const TOPE_ARCHIVO = 256 * KIB;
export const TOPE_ENCABEZADOS = 8 * KIB;

export const ESTADOS = Object.freeze({
  OK: 200,
  SOLICITUD_INVALIDA: 400,
  NO_AUTORIZADO: 401,
  NO_ENCONTRADO: 404,
  METODO_NO_PERMITIDO: 405,
  TIEMPO_AGOTADO: 408,
  DEMASIADOS: 429,
  ENCABEZADOS_GRANDES: 431,
  ERROR_INTERNO: 500,
});

/** Cuerpos de error mínimos: el texto del código y nada más. */
export const TEXTOS = Object.freeze({
  [ESTADOS.SOLICITUD_INVALIDA]: 'Solicitud inválida',
  [ESTADOS.NO_AUTORIZADO]: 'No autorizado',
  [ESTADOS.DEMASIADOS]: 'Demasiados intentos',
  [ESTADOS.NO_ENCONTRADO]: 'No encontrado',
  [ESTADOS.METODO_NO_PERMITIDO]: 'Método no permitido',
  [ESTADOS.TIEMPO_AGOTADO]: 'Tiempo agotado',
  [ESTADOS.ENCABEZADOS_GRANDES]: 'Encabezados demasiado grandes',
  [ESTADOS.ERROR_INTERNO]: 'Error interno',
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
export const INDICE = 'index.html';
export const FOTO = 'foto.json';

export const NOMBRES_ENCABEZADOS = Object.freeze([
  'Content-Security-Policy',
  'X-Frame-Options',
  'Referrer-Policy',
  'X-Content-Type-Options',
  'X-Robots-Tag',
]);

export const MAX_CONEXIONES = 200;
export const TIEMPO_SOCKET = 30 * SEGUNDO;

export const REALM_BASIC = 'Basic realm="Cerebro IDC", charset="UTF-8"';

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

export const VIGENCIA_CACHE = 5 * 60 * SEGUNDO;
export const MAX_CACHE = 4;
