// @ts-check
/**
 * Ciclo de la página: lectura de la foto cada 60 s y reloj cada 1 s.
 * Todo lo del entorno entra por parámetro (documento, petición, validador, hora, temporizador).
 */
import { leerFoto } from './foto.mjs';
import { MS_MINUTO } from './hora.mjs';
import { armarVista } from './vista.mjs';
import { pintarReloj, pintarVista, pintarSinFoto, dibujarLineas, marcarParpadeo } from './pintar.mjs';

/** Cada cuánto se lee la foto (ESPECIFICACION §2: cada 60 segundos). */
export const INTERVALO_LECTURA_MS = MS_MINUTO;
/** Tiempo límite de una lectura: la mitad del intervalo. */
export const LIMITE_LECTURA_MS = INTERVALO_LECTURA_MS / 2;
const MS_SEGUNDO = 1000;
/** Cada cuánto se repinta el reloj. */
export const INTERVALO_RELOJ_MS = MS_SEGUNDO;
/** Cuánto parpadea el punto de ESTADO tras cada cambio de estado (FORMA §2). */
export const PARPADEO_MS = 5 * MS_SEGUNDO;

/**
 * @param {() => void} fn
 * @param {number} ms
 * @returns {() => void} cancelar
 */
function programarPorOmision(fn, ms) {
  const id = globalThis.setInterval(fn, ms);
  return () => globalThis.clearInterval(id);
}

/**
 * Temporizador de una sola vez por omisión.
 * @param {() => void} fn
 * @param {number} ms
 * @returns {() => void} cancelar
 */
function unaVezPorOmision(fn, ms) {
  const id = globalThis.setTimeout(fn, ms);
  return () => globalThis.clearTimeout(id);
}

/**
 * @param {any} doc
 * @param {number} ahoraMs
 * @param {{ok: boolean, foto?: object}} lectura
 * @returns {boolean} true si cambió el texto de ESTADO
 */
function pintarLectura(doc, ahoraMs, lectura) {
  const vista = lectura.ok ? armarVista(lectura.foto, ahoraMs) : { ok: false };
  return vista.ok ? pintarVista(doc, vista) : pintarSinFoto(doc, 'error');
}

/**
 * @param {any} doc
 * @returns {boolean} true si cambió el texto de ESTADO
 */
function caerAError(doc) {
  try { return pintarSinFoto(doc, 'error'); } catch { return false; /* el documento ya no responde */ }
}

/**
 * @param {{
 *   doc: any,
 *   pedir: (url: string, opciones: object) => Promise<any>,
 *   validar: (texto: string) => unknown,
 *   ahora: () => number,
 *   irALogin?: () => void,
 *   programar?: (fn: () => void, ms: number) => () => void,
 *   unaVez?: (fn: () => void, ms: number) => () => void,
 * }} d
 * @returns {{detener: () => void, leer: () => Promise<void>}}
 */
export function iniciarCiclo({ doc, pedir, validar, ahora, irALogin, programar = programarPorOmision, unaVez = unaVezPorOmision }) {
  let secuencia = 0;
  let ultimaAplicada = 0;
  let detenido = false;
  /** @type {AbortController | null} */
  let controlVigente = null;
  /** @type {() => void} */
  let cancelarParpadeo = () => {};

  /** El punto de ESTADO parpadea solo PARPADEO_MS después de cada cambio de estado. */
  function parpadear() {
    cancelarParpadeo();
    cancelarParpadeo = () => {};
    const cancelar = unaVez(() => marcarParpadeo(doc, false), PARPADEO_MS);
    try {
      marcarParpadeo(doc, true);
    } catch (error) {
      cancelar();
      throw error;
    }
    cancelarParpadeo = cancelar;
  }

  /** Una lectura con su tiempo límite: al vencer, se aborta y cuenta como lectura fallida. */
  async function leerConLimite() {
    const control = new AbortController();
    controlVigente = control;
    const cancelarLimite = unaVez(() => control.abort(), LIMITE_LECTURA_MS);
    try {
      return await leerFoto({ pedir, validar, irALogin, signal: control.signal });
    } finally {
      cancelarLimite();
      if (controlVigente === control) controlVigente = null;
    }
  }

  /** Pinta la lectura y, si cambió el estado, enciende el parpadeo. Cualquier fallo cae a error. */
  function aplicar(/** @type {any} */ lectura) {
    if (lectura.sesionCaida === true) return; // la página va a /login: no se pinta como error de lectura
    let cambioEstado;
    try {
      cambioEstado = pintarLectura(doc, ahora(), lectura);
      if (cambioEstado) parpadear();
    } catch {
      if (caerAError(doc)) tratar(parpadear);
    }
  }

  /** Ejecuta `fn` y, si lanza, deja la página en error. @param {() => void} fn */
  function tratar(fn) {
    try { fn(); } catch { caerAError(doc); }
  }

  async function leer() {
    try {
      if (detenido) return;
      secuencia += 1;
      const mia = secuencia;
      const lectura = await leerConLimite();
      if (detenido || mia <= ultimaAplicada) return;
      ultimaAplicada = mia;
      aplicar(lectura);
    } catch {
      if (!detenido) caerAError(doc);
    }
  }

  tratar(() => {
    dibujarLineas(doc);
    if (pintarSinFoto(doc, 'cargando')) parpadear();
    pintarReloj(doc, ahora());
  });
  const cancelarLectura = programar(() => { leer(); }, INTERVALO_LECTURA_MS);
  const cancelarReloj = programar(() => tratar(() => pintarReloj(doc, ahora())), INTERVALO_RELOJ_MS);
  leer();
  return {
    detener() {
      detenido = true;
      for (const paso of [cancelarLectura, cancelarReloj, () => cancelarParpadeo(), () => controlVigente?.abort(), () => marcarParpadeo(doc, false)]) {
        try { paso(); } catch { /* un paso que falla no debe saltar los siguientes */ }
      }
    },
    leer,
  };
}
