// @ts-check
/**
 * Sondeo de `monitor.json` (Fábrica, 17-12: sin SSE). Cada 5 s pide la foto, la valida y entrega la nueva junto con la
 * anterior. Cada lectura tiene un plazo (10 s): si vence, se aborta y cuenta como fallo. Si falla, avisa y conserva lo
 * último. Respeta la pausa del navegador (pausar cancela la lectura en curso) y la pestaña oculta.
 * El movimiento reducido NO pausa los datos: eso lo resuelve la CSS. Todo entra por parámetro: sin DOM ni reloj propio.
 */
import { MS_MINUTO } from './hora.mjs';
import { leerMonitor, TOPE_MONITOR_BYTES } from './monitor-modelo.mjs';

/** Cada cuánto se vuelve a pedir `monitor.json` (5 s). */
export const INTERVALO_MS = MS_MINUTO / 12;
/** Plazo de cada lectura (10 s). */
export const PLAZO_LECTURA_MS = MS_MINUTO / 6;
const RUTA_MONITOR = 'monitor.json';

/**
 * @typedef {object} OpcionesCiclo
 * @property {(url: string, opciones: object) => Promise<any>} pedir `fetch`
 * @property {(fn: () => void, ms: number) => (() => void)} unaVez temporizador que devuelve su cancelación
 * @property {() => boolean} oculto la pestaña no se ve
 * @property {number} [plazoMs] plazo de cada lectura (por omisión `PLAZO_LECTURA_MS`)
 * @property {(nuevo: any, previo: any | null) => void} alMonitor
 * @property {(motivo: string) => void} alError
 * @property {(pausada: boolean) => void} alPausa
 */

/**
 * Una lectura: pide, comprueba el tamaño declarado ANTES de leer el cuerpo, valida y devuelve el monitor; lanza si algo falla.
 * @param {OpcionesCiclo} o @param {AbortSignal} signal
 * @returns {Promise<any>}
 */
async function pedirMonitor(o, signal) {
  const r = await o.pedir(RUTA_MONITOR, { cache: 'no-store', credentials: 'same-origin', redirect: 'error', headers: { Accept: 'application/json' }, signal });
  if (r?.ok !== true) throw new Error(`HTTP ${r?.status}`);
  const declarado = Number(r.headers?.get?.('content-length'));
  if (Number.isFinite(declarado) && declarado > TOPE_MONITOR_BYTES) throw new Error('pasa del tope');
  const leido = leerMonitor(await r.text());
  if (!leido.ok) throw new Error(leido.motivo);
  return leido.monitor;
}

/**
 * La lectura con su plazo: si vence (o se cancela) se aborta la petición y la promesa falla, aunque `fetch` no vuelva nunca.
 * @param {OpcionesCiclo} o
 * @returns {{promesa: Promise<any>, abortar: (motivo: string) => void}}
 */
function leerConPlazo(o) {
  const control = new AbortController();
  /** @type {(motivo: string) => void} */ let abortar = () => {};
  let cancelarPlazo = () => {};
  const corte = new Promise((_, rechazar) => {
    abortar = (motivo) => { control.abort(); rechazar(new Error(motivo)); };
    cancelarPlazo = o.unaVez(() => abortar('plazo vencido'), o.plazoMs ?? PLAZO_LECTURA_MS);
  });
  const lectura = pedirMonitor(o, control.signal);
  corte.catch(() => {});
  lectura.catch(() => {});
  return { promesa: Promise.race([lectura, corte]).finally(cancelarPlazo), abortar };
}

/**
 * @typedef {object} EstadoCiclo
 * @property {boolean} pausada
 * @property {boolean} detenido
 * @property {number} generacion sube con cada pausa o parada: una lectura de otra generación se ignora
 * @property {any | null} ultimo
 * @property {Promise<void> | null} enVuelo
 * @property {(() => void) | null} cancelar temporizador del próximo sondeo
 * @property {((motivo: string) => void) | null} abortarActual
 */

/** @param {OpcionesCiclo} o @param {EstadoCiclo} e @param {number} gen @returns {Promise<void>} una lectura; los fallos se avisan y no salen */
async function pedirUna(o, e, gen) {
  const { promesa, abortar } = leerConPlazo(o);
  e.abortarActual = abortar;
  try {
    const nuevo = await promesa;
    if (gen !== e.generacion) return;
    const previo = e.ultimo;
    e.ultimo = nuevo;
    o.alMonitor(nuevo, previo);
  } catch (error) {
    if (gen === e.generacion) o.alError(error instanceof Error ? error.message : 'error');
  }
}

/** Programa el próximo sondeo; con la pestaña oculta no pide, solo vuelve a programar. @param {OpcionesCiclo} o @param {EstadoCiclo} e */
function programar(o, e) {
  e.cancelar?.();
  e.cancelar = null;
  if (e.pausada || e.detenido) return;
  e.cancelar = o.unaVez(() => { e.cancelar = null; if (o.oculto()) programar(o, e); else void leer(o, e); }, INTERVALO_MS);
}

/** @param {OpcionesCiclo} o @param {EstadoCiclo} e @returns {Promise<void>} */
function leer(o, e) {
  if (e.enVuelo !== null) return e.enVuelo;
  const gen = e.generacion;
  e.enVuelo = pedirUna(o, e, gen).finally(() => { if (gen === e.generacion) { e.enVuelo = null; e.abortarActual = null; programar(o, e); } });
  return e.enVuelo;
}

/** Cancela la lectura en curso (sin avisar de error) y suelta el sondeo. @param {EstadoCiclo} e */
function soltar(e) {
  e.generacion += 1;
  e.abortarActual?.('cancelada');
  e.abortarActual = null;
  e.enVuelo = null;
  e.cancelar?.();
  e.cancelar = null;
}

/**
 * @param {OpcionesCiclo} o
 */
export function crearCicloMonitor(o) {
  /** @type {EstadoCiclo} */
  const e = { pausada: false, detenido: false, generacion: 0, ultimo: null, enVuelo: null, cancelar: null, abortarActual: null };
  return {
    leer: () => leer(o, e),
    /** Espera a que termine la lectura en curso (para las pruebas). */
    async espera() { await e.enVuelo; },
    iniciar() { void leer(o, e); },
    pausar() { e.pausada = true; soltar(e); o.alPausa(true); },
    reanudar() { e.pausada = false; o.alPausa(false); void leer(o, e); },
    pausada: () => e.pausada,
    ultimo: () => e.ultimo,
    /** La pestaña volvió a verse: lee al instante, salvo en pausa. */
    visibilidad() { if (!e.pausada && !e.detenido && !o.oculto()) void leer(o, e); },
    detener() { e.detenido = true; soltar(e); },
  };
}
