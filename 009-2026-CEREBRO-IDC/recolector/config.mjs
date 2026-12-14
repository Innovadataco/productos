/**
 * Opciones de la linea de comandos (lista cerrada, todas obligatorias y con ruta
 * absoluta; ninguna ruta real vive en el codigo) y tabla de codigos de salida.
 */
import path from 'node:path';
import { congelar, ok, falla } from './resultado.mjs';
import { leerDetalle, DETALLE_OMISION } from './integraciones.mjs';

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
  '--ejecutables': 'ejecutables',
  '--plist-web': 'plistWeb',
});

export const OPCIONES = congelar(Object.keys(NOMBRES));

/** El interruptor del comando completo de las integraciones: opcional, `si` o `no`, y por omision `no`. */
const OPCION_DETALLE = '--integracion-detalle';

/**
 * Codigos de salida del proceso, por paso y falla (el script los traduce a la plantilla).
 * Los detectores de 008 salieron del flujo (ESPECIFICACION v0.19): el paso 3 ya no existe y
 * 41, 42 y 63 quedan sin uso; la entrega sigue siendo el paso 4 para no mover los codigos 5x.
 */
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
  ENTREGA: 51,
  ESTADO_GUARDAR: 52,
});

const BASE_CAIDA = 60;

/**
 * Salida de una caida no clasificada dentro de un paso conocido.
 * @param {number} paso 1, 2 o 4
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
  [SALIDAS.ENTREGA]: { paso: 4, codigo: 'ENTREGA' },
  [SALIDAS.ESTADO_GUARDAR]: { paso: 4, codigo: 'ENTREGA' },
  [salidaCaida(1)]: { paso: 1, codigo: 'CAIDA' },
  [salidaCaida(2)]: { paso: 2, codigo: 'CAIDA' },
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
  if (!Array.isArray(argv) || argv.length % 2 !== 0) return falla('CONFIG');
  const config = {};
  let detalle = null;
  for (let i = 0; i < argv.length; i += 2) {
    if (argv[i] === OPCION_DETALLE) {
      detalle = detalle === null ? leerDetalle(argv[i + 1]) : null;
      if (detalle === null) return falla('CONFIG');
      config.integracionDetalle = detalle;
      continue;
    }
    const nombre = Object.hasOwn(NOMBRES, argv[i]) ? NOMBRES[argv[i]] : null;
    if (nombre === null || Object.hasOwn(config, nombre) || !rutaLimpia(argv[i + 1])) return falla('CONFIG');
    config[nombre] = argv[i + 1];
  }
  if (Object.keys(config).filter((k) => k !== 'integracionDetalle').length !== OPCIONES.length) return falla('CONFIG');
  config.integracionDetalle ??= leerDetalle(DETALLE_OMISION);
  return carpetasSeparadas(config) ? ok(config) : falla('CONFIG');
}
