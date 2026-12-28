// @ts-check
/**
 * Ciclo de la página: lectura de la foto cada 60 s y reloj cada 1 s. Con `crearFuente`, además la
 * conexión en tiempo real (SSE): mientras esté sana manda ella, y si no, la lectura sigue de respaldo.
 * Todo lo del entorno entra por parámetro (documento, petición, validador, hora, temporizador).
 */
import { leerFoto } from './foto.mjs';
import { crearConexion } from './conexion.mjs';
import { MS_MINUTO } from './hora.mjs';
import { armarVista } from './vista.mjs';
import { pintarReloj, pintarVista, pintarSinFoto, marcarParpadeo } from './pintar.mjs';
import { iniciarGrafo } from './grafo-pintar.mjs';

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
 * @param {{abierta: boolean, latidoMs: number} | null} tiempoReal
 * @param {ReadonlyArray<object> | null} programadas
 * @returns {boolean} true si cambió el texto de ESTADO
 */
function pintarLectura(doc, ahoraMs, lectura, tiempoReal, programadas) {
  const vista = lectura.ok ? armarVista(lectura.foto, ahoraMs, tiempoReal, programadas) : { ok: false };
  return vista.ok ? pintarVista(doc, vista) : pintarSinFoto(doc, 'error', tiempoReal !== null);
}

/**
 * @param {any} doc
 * @param {boolean} [tiempoReal]
 * @returns {boolean} true si cambió el texto de ESTADO
 */
function caerAError(doc, tiempoReal = false) {
  try { return pintarSinFoto(doc, 'error', tiempoReal); } catch { return false; /* el documento ya no responde */ }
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
 *   crearFuente?: (url: string) => any,
 *   azar?: () => number,
 *   programadas?: () => (ReadonlyArray<object> | null),
 * }} d
 * @returns {{detener: () => void, leer: () => Promise<void>, repintar: () => void}} `repintar` vuelve a pintar la última foto (por ejemplo, al llegar `programadas`)
 */
export function iniciarCiclo({
  doc, pedir, validar, ahora, irALogin, programar = programarPorOmision, unaVez = unaVezPorOmision, crearFuente, azar = Math.random, programadas = () => null,
}) {
  let secuencia = 0;
  let ultimaAplicada = 0;
  let detenido = false;
  /** @type {AbortController | null} */
  let controlVigente = null;
  /** @type {() => void} */
  let cancelarParpadeo = () => {};
  /** @type {object | null} */
  let ultimaFoto = null;
  /** @type {ReturnType<typeof crearConexion> | null} */
  let conexion = null;
  const tiempoReal = () => conexion?.tiempoReal() ?? null;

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
      ultimaFoto = lectura.ok ? lectura.foto : null;
      cambioEstado = pintarLectura(doc, ahora(), lectura, tiempoReal(), programadas());
      if (cambioEstado) parpadear();
    } catch {
      if (caerAError(doc, tiempoReal() !== null)) tratar(parpadear);
    }
  }

  /** Repinta la última foto con la hora de ahora (el estado de la barra depende del reloj). */
  function repintar() {
    if (detenido || ultimaFoto === null) return;
    aplicar({ ok: true, foto: ultimaFoto });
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
      if (detenido || mia <= ultimaAplicada || conexion?.sana() === true) return;
      ultimaAplicada = mia;
      aplicar(lectura);
    } catch {
      if (!detenido) caerAError(doc);
    }
  }

  tratar(() => {
    iniciarGrafo(doc);
    if (pintarSinFoto(doc, 'cargando')) parpadear();
    pintarReloj(doc, ahora());
  });
  const cancelarLectura = programar(() => { if (conexion?.sana() !== true) leer(); }, INTERVALO_LECTURA_MS);
  const cancelarReloj = programar(() => tratar(() => {
    pintarReloj(doc, ahora());
    if (conexion !== null) repintar();
  }), INTERVALO_RELOJ_MS);
  if (crearFuente !== undefined) {
    conexion = crearConexion({
      crearFuente, validar, ahora, unaVez, azar,
      alFoto: (foto) => aplicar({ ok: true, foto }),
      alCambio: () => tratar(repintar),
    });
  }
  leer();
  return {
    detener() {
      detenido = true;
      for (const paso of [cancelarLectura, cancelarReloj, () => conexion?.detener(), () => cancelarParpadeo(), () => controlVigente?.abort(), () => marcarParpadeo(doc, false)]) {
        try { paso(); } catch { /* un paso que falla no debe saltar los siguientes */ }
      }
    },
    leer,
    repintar,
  };
}
