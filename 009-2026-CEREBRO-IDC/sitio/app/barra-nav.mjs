// @ts-check
/**
 * Arranque de la barra de tableros (la cargan Inicio, Control de operacion y Mapa vivo). Inserta la barra al
 * inicio de `body`, recuerda el ultimo tablero, navega con las teclas 0, 1 y 2 con el foco en la barra (UN solo `keydown`) y mantiene
 * el estado «En vivo». En index.html no pide la foto: copia el estado que esa pagina ya pinta (G2); en el Home
 * y el Mapa lee `foto.json` cada minuto, sin redirigir a login. Todo el entorno entra por parametro.
 */
import { validarFoto } from '../esquema/validar.mjs';
import { leerFoto } from './foto.mjs';
import { MS_MINUTO } from './hora.mjs';
import { PLAZO_LECTURA_MS } from './monitor-ciclo.mjs';
import { guardarUltimo } from './ultimo-tablero.mjs';
import { paginaActual, hayPanelAbierto, destinoDeTecla, estadoVivo, estadoDesdePagina, FONDOS } from './barra-nav-modelo.mjs';
import { construirBarra, pintarVivo, reflejarInert } from './barra-nav-vista.mjs';

/** Cada cuanto se lee la foto en el Home y el Mapa. */
export const INTERVALO_VIVO_MS = MS_MINUTO;
const OPCIONES_TEXTO = Object.freeze({ childList: true, characterData: true, subtree: true });
const OPCIONES_INERT = Object.freeze({ attributes: true, attributeFilter: ['inert'] });

/**
 * @typedef {object} EntornoBarra
 * @property {any} doc
 * @property {(url: string, opciones: object) => Promise<any>} pedir
 * @property {(texto: string) => unknown} validar
 * @property {() => number} ahora
 * @property {(fn: () => void, ms: number) => (() => void)} cada temporizador repetido; devuelve como cancelarlo
 * @property {(fn: () => void, ms: number) => (() => void)} unaVez temporizador de una vez (el plazo de cada lectura); devuelve como cancelarlo
 * @property {(href: string) => void} navegar
 * @property {(el: any, fn: () => void, opciones: object) => (() => void)} observar observador de cambios; devuelve como cancelarlo
 * @property {() => any} [almacen] almacenamiento local (solo para las pruebas)
 */

/**
 * «En vivo» leyendo foto.json: cada lectura buena guarda `generada`; una lectura que falla (o un 401) no
 * borra la ultima buena, pero el tiempo sigue corriendo y a los 3 min se vuelve SIN DATOS. Cada lectura lleva un plazo
 * (10 s, como el monitor): una que nunca responde se aborta, y cada tick repinta la edad aunque haya una lectura en curso.
 * Con la pestana oculta no se lee; al volver a verse se lee al instante.
 * @param {EntornoBarra} entorno
 * @param {(estado: {texto: string}) => void} pintar
 * @returns {() => void} cancelar
 */
function mantenerPorFoto({ doc, pedir, validar, ahora, cada, unaVez }, pintar) {
  /** @type {unknown} */ let generada = null;
  let leyendo = false;
  const repintar = () => pintar(estadoVivo({ generada, ahoraMs: ahora() }));
  const leer = async () => {
    if (leyendo || doc.hidden === true) return;
    leyendo = true;
    const control = new AbortController();
    const cancelarPlazo = unaVez(() => control.abort(), PLAZO_LECTURA_MS);
    try {
      const lectura = await leerFoto({ pedir, validar, signal: control.signal });
      if (lectura.ok) generada = /** @type {any} */ (lectura.foto).generada;
    } finally {
      cancelarPlazo();
      leyendo = false;
      repintar();
    }
  };
  leer();
  doc.addEventListener('visibilitychange', () => { void leer(); });
  return cada(() => { repintar(); void leer(); }, INTERVALO_VIVO_MS);
}

/**
 * «En vivo» copiando `#barra-estado` de index.html (observador de solo lectura).
 * @param {EntornoBarra} entorno
 * @param {(estado: {texto: string}) => void} pintar
 * @returns {() => void} cancelar
 */
function mantenerPorPagina({ doc, observar }, pintar) {
  const origen = doc.getElementById('barra-estado');
  if (origen === null || origen === undefined) { pintar(estadoDesdePagina(null)); return () => {}; }
  const copiar = () => pintar(estadoDesdePagina(origen.textContent));
  copiar();
  return observar(origen, copiar, OPCIONES_TEXTO);
}

/**
 * Teclas 0, 1 y 2 (WCAG 2.1.4, G3): el unico `keydown` de la barra, registrado en el `<nav id="bn">` y no en el
 * documento: solo actuan con el foco DENTRO de la barra (el evento llega por burbujeo desde sus enlaces).
 * @param {EntornoBarra} entorno
 * @param {string | null} actual
 * @param {any} barra el `<nav id="bn">`
 */
function instalarTeclas({ doc, navegar }, actual, barra) {
  barra.addEventListener('keydown', (/** @type {any} */ e) => {
    const destino = destinoDeTecla(e, { panelAbierto: hayPanelAbierto(doc) });
    if (destino !== null && destino.id !== actual) navegar(destino.href);
  });
}

/**
 * @param {EntornoBarra} entorno
 * @param {any} barra
 * @returns {Array<() => void>} cancelar
 */
function reflejarPaneles({ doc, observar }, barra) {
  const salto = saltoDeBody(doc);
  return FONDOS.flatMap((id) => {
    const fondo = doc.getElementById(id);
    if (fondo === null || fondo === undefined) return [];
    const reflejar = () => reflejarInert(fondo, barra, salto);
    reflejar();
    return [observar(fondo, reflejar, OPCIONES_INERT)];
  });
}

/**
 * El enlace «Saltar al contenido» si es hijo de `body`; si no, `null`.
 * @param {any} doc
 * @returns {any}
 */
function saltoDeBody(doc) {
  const salto = doc.querySelector?.('a[href="#principal"]') ?? null;
  return salto !== null && salto.parentNode === doc.body ? salto : null;
}

/**
 * Donde va la barra: justo DESPUES del enlace «Saltar al contenido» si es hijo de `body` (debe ser lo primero que se
 * alcanza con Tab); si no hay salto, al principio.
 * @param {any} doc
 * @returns {any}
 */
function despuesDelSalto(doc) {
  const salto = saltoDeBody(doc);
  return (salto !== null ? salto.nextSibling : doc.body.firstChild) ?? null;
}

/**
 * @param {EntornoBarra} entorno
 * @returns {{refs: ReturnType<typeof construirBarra>, detener: () => void}}
 */
export function iniciarBarra(entorno) {
  const { doc } = entorno;
  const actual = paginaActual(doc);
  const refs = construirBarra(doc, actual);
  doc.body.insertBefore(refs.barra, despuesDelSalto(doc));
  guardarUltimo(actual, entorno.almacen); // solo operacion y mapa: el Inicio y lo desconocido se rechazan ahi
  instalarTeclas(entorno, actual, refs.barra);
  const pintar = (/** @type {{texto: string}} */ estado) => pintarVivo(refs, estado);
  const cancelar = [
    ...reflejarPaneles(entorno, refs.barra),
    actual === 'operacion' ? mantenerPorPagina(entorno, pintar) : mantenerPorFoto(entorno, pintar),
  ];
  return { refs, detener: () => { for (const c of cancelar) c(); } };
}

if (typeof document !== 'undefined') {
  iniciarBarra({
    doc: document,
    pedir: (url, opciones) => fetch(url, opciones),
    validar: validarFoto,
    ahora: () => Date.now(),
    cada: (fn, ms) => { const id = setInterval(fn, ms); return () => clearInterval(id); },
    unaVez: (fn, ms) => { const id = setTimeout(fn, ms); return () => clearTimeout(id); },
    navegar: (href) => location.assign(href),
    observar: (el, fn, opciones) => { const o = new MutationObserver(fn); o.observe(el, opciones); return () => o.disconnect(); },
  });
}
