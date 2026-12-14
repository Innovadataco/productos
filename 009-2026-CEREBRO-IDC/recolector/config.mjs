/**
 * Opciones de la linea de comandos (lista cerrada, todas obligatorias y con ruta
 * absoluta; ninguna ruta real vive en el codigo) y tabla de codigos de salida.
 */
import path from 'node:path';
import { congelar, ok, falla } from './resultado.mjs';

/** Opcion -> nombre en la configuracion. */
const NOMBRES = congelar({
  '--odin': 'odin',
  '--bandeja': 'bandeja',
  '--sesiones-log': 'sesionesLog',
  '--proyectos': 'proyectos',
  '--vigia': 'vigia',
  '--repo-codigo': 'repoCodigo',
  '--repo-gestion': 'repoGestion',
  '--estado': 'estado',
  '--entrega': 'entrega',
  '--python': 'python',
  '--detector-vivo': 'detectorVivo',
  '--detector-r2f': 'detectorR2f',
});

export const OPCIONES = congelar(Object.keys(NOMBRES));

/** Codigos de salida del proceso, por paso y falla (el script los traduce a la plantilla). */
export const SALIDAS = congelar({
  CONFIG: 20,
  BANDEJA: 21,
  HISTORIAL: 22,
  ODIN: 23,
  SESIONES: 24,
  VIGIA: 25,
  COMMITS: 26,
  ESTADO: 27,
  RELOJ: 28,
  ESQUEMA_RECHAZA: 31,
  ESQUEMA_FALLA: 32,
  DETECTOR_VIVO: 41,
  DETECTOR_R2F: 42,
  ENTREGA: 51,
  ESTADO_GUARDAR: 52,
});

const BASE_CAIDA = 60;

/**
 * Salida de una caida no clasificada dentro de un paso conocido.
 * @param {number} paso 1 a 4
 * @returns {number}
 */
export function salidaCaida(paso) {
  return BASE_CAIDA + paso;
}

/** Salida -> paso y codigo del aviso. La CONFIG y lo desconocido no estan: son `paso 0 · CAIDA`. */
export const DESTINO = congelar({
  [SALIDAS.BANDEJA]: { paso: 1, codigo: 'FUENTE' },
  [SALIDAS.HISTORIAL]: { paso: 1, codigo: 'FUENTE' },
  [SALIDAS.ODIN]: { paso: 1, codigo: 'FUENTE' },
  [SALIDAS.SESIONES]: { paso: 1, codigo: 'FUENTE' },
  [SALIDAS.VIGIA]: { paso: 1, codigo: 'FUENTE' },
  [SALIDAS.COMMITS]: { paso: 1, codigo: 'FUENTE' },
  [SALIDAS.ESTADO]: { paso: 1, codigo: 'FUENTE' },
  [SALIDAS.RELOJ]: { paso: 1, codigo: 'FUENTE' },
  [SALIDAS.ESQUEMA_RECHAZA]: { paso: 2, codigo: 'ESQUEMA' },
  [SALIDAS.ESQUEMA_FALLA]: { paso: 2, codigo: 'ESQUEMA' },
  [SALIDAS.DETECTOR_VIVO]: { paso: 3, codigo: 'DETECTOR' },
  [SALIDAS.DETECTOR_R2F]: { paso: 3, codigo: 'DETECTOR' },
  [SALIDAS.ENTREGA]: { paso: 4, codigo: 'ENTREGA' },
  [SALIDAS.ESTADO_GUARDAR]: { paso: 4, codigo: 'ENTREGA' },
  [salidaCaida(1)]: { paso: 1, codigo: 'CAIDA' },
  [salidaCaida(2)]: { paso: 2, codigo: 'CAIDA' },
  [salidaCaida(3)]: { paso: 3, codigo: 'CAIDA' },
  [salidaCaida(4)]: { paso: 4, codigo: 'CAIDA' },
});

/**
 * @param {unknown} valor
 * @returns {boolean} ruta absoluta, normalizada y sin caracteres de control
 */
function rutaLimpia(valor) {
  return typeof valor === 'string' && path.isAbsolute(valor) && path.normalize(valor) === valor
    && !/[\x00-\x1f\x7f]/.test(valor) && valor.length > 1 && !valor.includes('/../');
}

/**
 * La carpeta de estado y la de entrega no son la misma ni una cuelga de la otra.
 * @param {Record<string, string>} config
 * @returns {boolean}
 */
function carpetasSeparadas({ estado, entrega }) {
  const a = `${estado.replace(/\/+$/, '')}/`;
  const b = `${entrega.replace(/\/+$/, '')}/`;
  return !a.startsWith(b) && !b.startsWith(a);
}

/**
 * @param {unknown} argv lista de `--opcion valor`
 * @returns {Readonly<{ok: true, valor: Record<string, string>}|{ok: false, codigo: 'CONFIG'}>}
 */
export function leerConfig(argv) {
  if (!Array.isArray(argv) || argv.length !== OPCIONES.length * 2) return falla('CONFIG');
  const config = {};
  for (let i = 0; i < argv.length; i += 2) {
    const nombre = Object.hasOwn(NOMBRES, argv[i]) ? NOMBRES[argv[i]] : null;
    if (nombre === null || Object.hasOwn(config, nombre) || !rutaLimpia(argv[i + 1])) return falla('CONFIG');
    config[nombre] = argv[i + 1];
  }
  return carpetasSeparadas(config) ? ok(config) : falla('CONFIG');
}
