// @ts-check
/**
 * Modelo de la barra de tableros (funciones puras, sin tocar el documento salvo para leerlo): en que pagina
 * se esta, a donde lleva cada tecla (0, 1, 2) y que dice el estado «En vivo». Ninguna funcion lanza.
 */
import { tableroPorTecla } from './tableros.mjs';
import { SIN_DATOS_MS } from './barra.mjs';
import { leerGenerada, edadMs, esAdelantada } from './hora.mjs';

/** Texto del estado cuando no hay foto o ya no es reciente. */
export const TEXTO_SIN_DATOS = 'SIN DATOS';

const SIN_DATOS = Object.freeze({ texto: TEXTO_SIN_DATOS });
const VACIO = Object.freeze({ texto: '' });
/** Identificadores propios de cada pagina: el saludo del Home, el titulo de la consola y el titulo del Mapa. */
const PAGINAS = Object.freeze([['home-saludo', 'inicio'], ['titulo-pagina', 'operacion'], ['mv-titulo', 'mapa']]);
/** Contenedores que quedan `inert` cuando se abre un panel (consola y Mapa). */
export const FONDOS = Object.freeze(['fondo', 'mv-fondo']);
const SELECTOR_DIALOGO = 'dialog[open], [aria-modal="true"]';
const ETIQUETAS_EDITABLES = Object.freeze(['INPUT', 'TEXTAREA', 'SELECT']);
/** Estado de index.html (`EN VIVO · foto HH:MM` o `RECONECTANDO · foto HH:MM`): la foto es reciente en ambos. */
const ESTADO_PAGINA_VIVO = /^(EN VIVO|RECONECTANDO) · foto ((?:[01][0-9]|2[0-3]):[0-5][0-9])$/;

/**
 * @param {any} doc
 * @returns {'inicio' | 'operacion' | 'mapa' | null} la pagina donde esta la barra, por el id que solo ella tiene
 */
export function paginaActual(doc) {
  try {
    const pagina = PAGINAS.find(([id]) => doc.getElementById(id) !== null);
    return pagina === undefined ? null : /** @type {'inicio' | 'operacion' | 'mapa'} */ (pagina[1]);
  } catch {
    return null;
  }
}

/**
 * @param {any} el
 * @returns {boolean} true si en ese elemento se escribe texto (input, textarea, select o contenteditable)
 */
export function esEditable(el) {
  if (typeof el !== 'object' || el === null) return false;
  return ETIQUETAS_EDITABLES.includes(String(el.tagName).toUpperCase()) || el.isContentEditable === true;
}

/**
 * @param {any} doc
 * @returns {boolean} true si hay un panel o dialogo abierto (el fondo de la pagina queda `inert`)
 */
export function hayPanelAbierto(doc) {
  try {
    if (FONDOS.some((id) => doc.getElementById(id)?.getAttribute('inert') != null)) return true;
    return (doc.querySelector?.(SELECTOR_DIALOGO) ?? null) !== null;
  } catch {
    return false;
  }
}

/**
 * Tablero al que lleva una tecla, o null si no debe hacer nada. Solo actua con la tecla sola (0, 1 o 2): sin
 * modificadores, sin composicion de texto, sin repeticion, fuera de campos de texto y sin panel abierto.
 * Si no se sabe si hay panel (`panelAbierto` distinto de false), no actua.
 * @param {any} e evento `keydown`
 * @param {{panelAbierto?: boolean}} [estado]
 * @returns {import('./tableros.mjs').Tablero | null}
 */
export function destinoDeTecla(e, { panelAbierto } = {}) {
  if (typeof e !== 'object' || e === null) return null;
  if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return null;
  if (e.isComposing || e.defaultPrevented || e.repeat) return null;
  if (esEditable(e.target)) return null;
  if (panelAbierto !== false) return null;
  return tableroPorTecla(e.key);
}

/**
 * @param {{generada: unknown, ahoraMs: number}} datos `generada` de la foto y el instante actual
 * @returns {Readonly<{texto: string}>} «En vivo · foto de HH:MM» (hora de Bogota) o «SIN DATOS»
 */
export function estadoVivo({ generada, ahoraMs }) {
  const g = leerGenerada(generada);
  if (!g.ok || typeof ahoraMs !== 'number' || !Number.isFinite(ahoraMs)) return SIN_DATOS;
  if (esAdelantada(g.epocaMs, ahoraMs) || edadMs(g.epocaMs, ahoraMs) > SIN_DATOS_MS) return SIN_DATOS;
  return Object.freeze({ texto: `En vivo · foto de ${g.hora}` });
}

/**
 * Traduce el estado que ya pinta index.html (la barra no pide la foto en esa pagina).
 * @param {unknown} texto contenido de `#barra-estado`
 * @returns {Readonly<{texto: string}>} «En vivo · foto de HH:MM», «Reconectando · foto de HH:MM» (la consola reconecta) o «SIN DATOS»; vacio mientras la pagina no ha pintado nada
 */
export function estadoDesdePagina(texto) {
  if (typeof texto !== 'string') return SIN_DATOS;
  const limpio = texto.trim();
  if (limpio === '') return VACIO;
  const partes = ESTADO_PAGINA_VIVO.exec(limpio);
  if (partes === null) return SIN_DATOS;
  const palabra = partes[1] === 'EN VIVO' ? 'En vivo' : 'Reconectando';
  return Object.freeze({ texto: `${palabra} · foto de ${partes[2]}` });
}
