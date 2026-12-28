/**
 * Opciones de la linea de comandos (lista cerrada, todas obligatorias y con ruta
 * absoluta; ninguna ruta real vive en el codigo) y tabla de codigos de salida.
 */
import fs from 'node:fs';
import path from 'node:path';
import { congelar, ok, falla } from './resultado.mjs';
import { leerDetalle, DETALLE_OMISION } from './integraciones.mjs';
import { marcaDecideValida } from './marca-decide.mjs';
import { nombreDuenoValido, chocaConListas } from './nombre-dueno.mjs';
import { analizarUrlSalud } from './salud-008.mjs';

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

/** Dominio propio del operador: opcional, una sola vez, y solo para reconocer curl/wget hacia el. No entra al repo. */
const OPCION_DOMINIO = '--dominio-propio';

/** La marca de decision de la BANDEJA: opcional, una sola vez, un literal validado. Va fuera del repo (en el plist). */
const OPCION_MARCA_DECIDE = '--marca-decide';

/** El nombre del dueno a limpiar de lo servido: opcional, una sola vez, un literal validado. Va fuera del repo (en el plist); no se registra. */
const OPCION_NOMBRE_DUENO = '--nombre-dueno';
/**
 * La URL de la ruta de salud de 008 (monitor-5): opcional, una sola vez, https con nombre de host (`analizarUrlSalud`). Va fuera del repo (en el plist)
 * y es lo unico que hace salir a la red al recolector; una invalida es CONFIG sin repetir el valor. Sin ella no hay consulta.
 */
const OPCION_SALUD_008 = '--salud-008';

/**
 * Rutas OPCIONALES del Monitor de trabajo (una sola vez cada una, ruta absoluta limpia; se permiten espacios, como el de
 * «Application Support»): el TABLERO.md de ODIN, el archivo de tareas programadas de la app y la carpeta de agentes de
 * launchd. Sin ellas el monitor sigue sin esa parte. No entran a `OPCIONES`.
 */
const OPCIONALES_RUTA = congelar({
  '--tablero': 'tablero', '--programadas': 'programadas', '--launchd': 'launchd',
  // tokens por rol (monitor-4): las historias por dia y por hora (archivos que solo crecen); sin ellas no hay historia ni alertas
  '--historia-tokens': 'historiaTokens', '--historia-hora': 'historiaHora',
});

/** `--alerta-veces N`: el N de la alerta de consumo anormal (entero de 2 a 1000; el de produccion es 5). Una sola vez. */
const OPCION_ALERTA_VECES = '--alerta-veces';
const ALERTA_VECES_MIN = 2;
const ALERTA_VECES_MAX = 1000;
const RE_ENTERO = /^[0-9]{1,4}$/;

/** `--reconstruir-tokens AAAA-MM-DD`: comando aparte que arma la historia por dia desde esa fecha hasta ayer. Una sola vez. */
const OPCION_RECONSTRUIR = '--reconstruir-tokens';

const CLAVES_OPCIONALES = congelar(['integracionDetalle', 'dominioPropio', 'marcaDecide', 'nombreDueno', 'salud008', 'alertaVeces', 'reconstruirTokens', ...Object.values(OPCIONALES_RUTA)]);
const TOPE_DOMINIO = 253;
const RE_ETIQUETA_DOMINIO = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * @param {unknown} valor
 * @returns {boolean} 2 a 5 etiquetas de 1 a 63 caracteres [a-z0-9-], sin guion al inicio ni al final, en
 *   minusculas, de 253 caracteres como maximo, sin esquema, ruta ni puerto
 */
function dominioValido(valor) {
  if (typeof valor !== 'string' || valor.length > TOPE_DOMINIO) return false;
  const etiquetas = valor.split('.');
  return etiquetas.length >= 2 && etiquetas.length <= 5 && etiquetas.every((e) => RE_ETIQUETA_DOMINIO.test(e));
}

/** @returns {boolean} un entero de 2 a 1000, solo cifras (sin signo, ceros de relleno ni decimales) */
function alertaVecesValida(valor) {
  if (typeof valor !== 'string' || !RE_ENTERO.test(valor) || (valor.length > 1 && valor.startsWith('0'))) return false;
  return Number(valor) >= ALERTA_VECES_MIN && Number(valor) <= ALERTA_VECES_MAX;
}

/** @returns {boolean} una fecha `AAAA-MM-DD` que existe en el calendario */
function fechaReconstruirValida(valor) {
  if (typeof valor !== 'string' || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(valor)) return false;
  const ms = Date.parse(`${valor}T00:00:00Z`);
  return Number.isFinite(ms) && new Date(ms).toISOString().startsWith(valor);
}

const RE_NOMBRE_HISTORIA = /^[A-Za-z0-9._-]{1,64}$/;

/** @returns {boolean} la ruta existe y es una carpeta */
const esCarpeta = (ruta) => { try { return fs.statSync(ruta).isDirectory(); } catch { return false; } };

/**
 * Las rutas de las dos historias de tokens: archivos con nombre de 1 a 64 caracteres sin espacios (lo exige el temporal de la poda), distintas entre si y de
 * cualquier otra ruta de la configuracion, fuera de `--entrega` (carpeta publicada) y que no sean una carpeta.
 * @param {Record<string, string>} config
 * @returns {boolean}
 */
function historiasValidas(config) {
  const historias = [config.historiaTokens, config.historiaHora].filter((r) => r !== undefined);
  if (historias.length === 0) return true;
  const entrega = `${config.entrega.replace(/\/+$/, '')}/`;
  const otras = new Set(Object.entries(config).filter(([k, v]) => typeof v === 'string' && k !== 'historiaTokens' && k !== 'historiaHora' && v.startsWith('/')).map(([, v]) => v));
  return new Set(historias).size === historias.length && historias.every((r) => RE_NOMBRE_HISTORIA.test(path.basename(r)) && !r.startsWith(entrega) && !otras.has(r) && !esCarpeta(r));
}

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
  let dominio = null;
  let marca = null;
  let nombreDueno = null;
  for (let i = 0; i < argv.length; i += 2) {
    if (argv[i] === OPCION_DETALLE) {
      detalle = detalle === null ? leerDetalle(argv[i + 1]) : null;
      if (detalle === null) return falla('CONFIG');
      config.integracionDetalle = detalle;
      continue;
    }
    if (argv[i] === OPCION_DOMINIO) {
      if (dominio !== null || !dominioValido(argv[i + 1])) return falla('CONFIG');
      dominio = argv[i + 1];
      config.dominioPropio = dominio;
      continue;
    }
    if (argv[i] === OPCION_MARCA_DECIDE) {
      if (marca !== null || !marcaDecideValida(argv[i + 1])) return falla('CONFIG');
      marca = argv[i + 1];
      config.marcaDecide = marca;
      continue;
    }
    if (argv[i] === OPCION_NOMBRE_DUENO) {
      // Un literal que limpiaria un valor de una lista cerrada haria rechazar la foto en cada corrida: es CONFIG, sin el valor.
      if (nombreDueno !== null || !nombreDuenoValido(argv[i + 1]) || chocaConListas(argv[i + 1])) return falla('CONFIG');
      nombreDueno = argv[i + 1];
      config.nombreDueno = nombreDueno;
      continue;
    }
    if (argv[i] === OPCION_SALUD_008) {
      // Una URL que no cumple TODAS las reglas es CONFIG, sin el valor (como `--nombre-dueno`).
      if (Object.hasOwn(config, 'salud008') || analizarUrlSalud(argv[i + 1]) === null) return falla('CONFIG');
      config.salud008 = argv[i + 1];
      continue;
    }
    if (argv[i] === OPCION_ALERTA_VECES) {
      if (Object.hasOwn(config, 'alertaVeces') || !alertaVecesValida(argv[i + 1])) return falla('CONFIG');
      config.alertaVeces = Number(argv[i + 1]);
      continue;
    }
    if (argv[i] === OPCION_RECONSTRUIR) {
      if (Object.hasOwn(config, 'reconstruirTokens') || !fechaReconstruirValida(argv[i + 1])) return falla('CONFIG');
      config.reconstruirTokens = argv[i + 1];
      continue;
    }
    if (Object.hasOwn(OPCIONALES_RUTA, argv[i])) {
      const clave = OPCIONALES_RUTA[argv[i]];
      if (Object.hasOwn(config, clave) || !rutaLimpia(argv[i + 1])) return falla('CONFIG');
      config[clave] = argv[i + 1];
      continue;
    }
    const nombre = Object.hasOwn(NOMBRES, argv[i]) ? NOMBRES[argv[i]] : null;
    if (nombre === null || Object.hasOwn(config, nombre) || !rutaLimpia(argv[i + 1])) return falla('CONFIG');
    config[nombre] = argv[i + 1];
  }
  if (Object.keys(config).filter((k) => !CLAVES_OPCIONALES.includes(k)).length !== OPCIONES.length) return falla('CONFIG');
  config.integracionDetalle ??= leerDetalle(DETALLE_OMISION);
  config.dominioPropio ??= null;
  config.marcaDecide ??= null;
  config.nombreDueno ??= null;
  config.salud008 ??= null;
  return carpetasSeparadas(config) && historiasValidas(config) ? ok(config) : falla('CONFIG');
}
