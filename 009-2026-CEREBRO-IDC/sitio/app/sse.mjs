// @ts-check
/**
 * Conexión en tiempo real (SSE) en `eventos`, mismo origen. Recibe `event: foto` (estado completo),
 * `event: delta` (cambio sobre la foto anterior) y `event: ping` con `data: 0` (latido). Si la
 * secuencia se rompe, o un texto no vale, cierra y reconecta con espera creciente de 5 s a 60 s,
 * con variación al azar. No toca el DOM ni el reloj: todo entra por parámetro.
 */

export const ESPERA_INICIAL_MS = 5000;
export const ESPERA_MAXIMA_MS = 60 * 1000;
/** Sin ningún latido durante este tiempo, la conexión se da por muerta. */
export const SILENCIO_MAXIMO_MS = 120000;
const VARIACION = 0.2;
const ENTERO = /^(0|[1-9][0-9]{0,14})$/;

/**
 * @typedef {object} OpcionesSse
 * @property {(url: string) => any} crearFuente `new EventSource(url)`
 * @property {(fn: () => void, ms: number) => (() => void)} unaVez temporizador que devuelve su cancelación
 * @property {() => number} azar número en [0, 1)
 * @property {(datos: string) => boolean} alFoto true si la foto vale
 * @property {(datos: string) => boolean} alDelta true si el cambio se aplicó
 * @property {() => void} alLatido
 * @property {() => void} alCambio cambió el estado de la conexión
 * @property {() => number} [ahora]
 */

/**
 * @param {string} id
 * @returns {number | null} la secuencia, o null si no es un entero válido
 */
function secuenciaDe(id) {
  return typeof id === 'string' && ENTERO.test(id) ? Number(id) : null;
}

/**
 * @typedef {object} EstadoSse
 * @property {any} fuente
 * @property {boolean} abierta
 * @property {boolean} detenida
 * @property {number} espera
 * @property {number | null} base secuencia de la última foto o delta de esta conexión
 * @property {number | null} latido hora del último latido
 * @property {(() => void) | null} cancelarGuardian
 * @property {(() => void) | null} cancelarEspera
 */

/** @returns {EstadoSse} */
const estadoInicial = () => ({
  fuente: null, abierta: false, detenida: false, espera: ESPERA_INICIAL_MS, base: null, latido: null,
  cancelarGuardian: null, cancelarEspera: null,
});

/** @param {EstadoSse} e */
function cerrarFuente(e) {
  if (e.fuente !== null) e.fuente.close();
  e.fuente = null;
  e.abierta = false;
  e.cancelarGuardian?.();
  e.cancelarGuardian = null;
}

/** Cierra la conexión y programa la siguiente, con la espera creciente y su variación al azar. */
function romper(/** @type {EstadoSse} */ e, /** @type {OpcionesSse} */ o) {
  if (e.detenida) return;
  const habia = e.fuente !== null;
  cerrarFuente(e);
  if (e.cancelarEspera === null) {
    const ms = Math.round(e.espera * (1 - VARIACION + 2 * VARIACION * o.azar()));
    e.cancelarEspera = o.unaVez(() => { e.cancelarEspera = null; conectar(e, o); }, ms);
    e.espera = Math.min(e.espera * 2, ESPERA_MAXIMA_MS);
  }
  if (habia) o.alCambio();
}

/** Un latido: la espera vuelve al comienzo y el guardián se reinicia. */
function latir(/** @type {EstadoSse} */ e, /** @type {OpcionesSse} */ o) {
  e.latido = (o.ahora ?? Date.now)();
  e.espera = ESPERA_INICIAL_MS;
  e.cancelarGuardian?.();
  e.cancelarGuardian = o.unaVez(() => romper(e, o), SILENCIO_MAXIMO_MS);
  o.alLatido();
}

/**
 * Ejecuta `fn` solo si esta conexión sigue siendo la vigente; si devuelve false o lanza, rompe la conexión.
 * @param {EstadoSse} e
 * @param {OpcionesSse} o
 * @param {any} fuente
 * @param {() => boolean | void} fn
 */
function vigente(e, o, fuente, fn) {
  if (e.detenida || e.fuente !== fuente) return;
  let bien = false;
  try { bien = fn() !== false; } catch { bien = false; }
  if (!bien) romper(e, o);
}

/** Un delta solo vale si es el siguiente de la secuencia y quien lo aplica lo acepta. */
function aplicarDelta(/** @type {EstadoSse} */ e, /** @type {OpcionesSse} */ o, /** @type {any} */ m) {
  const id = secuenciaDe(m.lastEventId);
  if (e.base === null || id === null || id !== e.base + 1) return false;
  if (!o.alDelta(m.data)) return false;
  e.base = id;
  latir(e, o);
  return true;
}

/** @param {EstadoSse} e @param {OpcionesSse} o @param {any} f la fuente recién abierta */
function escuchar(e, o, f) {
  const en = (/** @type {string} */ tipo, /** @type {(m: any) => boolean | void} */ fn) =>
    f.addEventListener(tipo, (/** @type {any} */ m) => vigente(e, o, f, () => fn(m)));
  en('open', () => {
    e.abierta = true;
    e.cancelarGuardian?.();
    e.cancelarGuardian = o.unaVez(() => romper(e, o), SILENCIO_MAXIMO_MS);
    o.alCambio();
  });
  en('error', () => false);
  en('ping', (m) => { if (m.data === '0') latir(e, o); });
  en('foto', (m) => {
    if (!o.alFoto(m.data)) return false;
    e.base = secuenciaDe(m.lastEventId);
    latir(e, o);
    return true;
  });
  en('delta', (m) => aplicarDelta(e, o, m));
}

/** @param {EstadoSse} e @param {OpcionesSse} o */
function conectar(e, o) {
  if (e.detenida) return;
  e.base = null;
  try {
    e.fuente = o.crearFuente('eventos');
  } catch {
    e.fuente = null;
    romper(e, o);
    return;
  }
  escuchar(e, o, e.fuente);
}

/**
 * @param {OpcionesSse} o
 * @returns {{abierta: () => boolean, ultimoLatidoMs: () => number | null, detener: () => void}}
 */
export function iniciarSse(o) {
  const e = estadoInicial();
  conectar(e, o);
  return {
    abierta: () => e.abierta,
    ultimoLatidoMs: () => e.latido,
    detener() {
      e.detenida = true;
      cerrarFuente(e);
      e.cancelarEspera?.();
      e.cancelarEspera = null;
    },
  };
}
