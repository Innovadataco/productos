// @ts-check
/**
 * Pintado del Home. Todo texto va por `textContent` y las clases salen de una lista cerrada: nunca HTML armado con
 * datos ni estilos escritos desde el codigo. Los enlaces de las tarjetas son fijos en el HTML y aqui no se tocan;
 * solo «Continuar» recibe un href, y siempre de la lista cerrada de tableros.
 */
import { elemento } from './dom.mjs';
import { contar, fijarTexto } from './numeros.mjs';
import { pintarFranjaCargando } from './tokens-inicio.mjs';
import { ESTADOS_PROYECTO } from './monitor-modelo.mjs';
import { cifra, fechaBogota, partesBogota, saludo, textoContinuar, frasesLinea, SIN_DATO, CARGANDO } from './home-modelo.mjs';

const RAYA = '—';
const SIN_PROYECTOS = 'sin proyectos';

/** Clases que el codigo del Home puede poner: lista cerrada. */
export const CLASES_HOME = Object.freeze([
  'oculto', 'hm-sd', 'hm-fila', 'hm-cod', 'hm-titulo', 'hm-pil', 'hm-vacio', 'hm-e-curso', 'hm-e-espera', 'hm-e-pausa', 'hm-e-cerrado',
]);
const CLASE_ESTADO = new Map([['EN_CURSO', 'hm-e-curso'], ['ESPERA', 'hm-e-espera'], ['EN_PAUSA', 'hm-e-pausa'], ['CERRADO', 'hm-e-cerrado']]);
const TEXTO_ESTADO = new Map(ESTADOS_PROYECTO.map((e) => [e.valor, e.texto]));
/** Id de cada conteo por estado. */
const ID_CONTEO = Object.freeze([['EN_CURSO', 'home-n-en-curso'], ['ESPERA', 'home-n-espera'], ['EN_PAUSA', 'home-n-en-pausa'], ['CERRADO', 'home-n-cerrado']]);
/** Firma de lo ultimo pintado en la lista de proyectos: si no cambia, no se reconstruye. */
const FIRMAS = new WeakMap();

/** @param {unknown} clase @returns {string} */
function claseHome(clase) {
  if (typeof clase !== 'string' || !CLASES_HOME.includes(clase)) throw new TypeError(`clase fuera de la lista cerrada: ${String(clase)}`);
  return clase;
}

/** Escribe el texto solo si cambio. @param {any} el @param {string} valor @returns {boolean} */
function escribir(el, valor) {
  if (el.textContent === valor) return false;
  el.textContent = valor;
  return true;
}

/** Pone o quita una clase de la lista, solo si hace falta. @param {any} el @param {string} clase @param {boolean} activa */
function marcar(el, clase, activa) {
  const c = claseHome(clase);
  if (el.classList.contains(c) !== activa) el.classList.toggle(c, activa);
}

/** Elemento nuevo con clases de la lista cerrada y texto. @param {any} doc @param {string} etiqueta @param {string[]} clases @param {string} texto */
function nuevo(doc, etiqueta, clases, texto) {
  const el = doc.createElement(etiqueta);
  for (const c of clases) el.classList.add(claseHome(c));
  el.textContent = texto;
  return el;
}

/** Escribe el texto de una cifra (un numero cuenta hasta su valor; con movimiento reducido sale directo) y marca con `hm-sd` lo que no es un numero. @param {any} doc @param {string} id @param {string} texto */
function escribirCifra(doc, id, texto) {
  const el = elemento(doc, id);
  if (/^\d+$/.test(texto)) contar(el, Number(texto)); else fijarTexto(el, texto);
  marcar(el, 'hm-sd', texto === SIN_DATO || texto === CARGANDO);
}

/** Escribe una cifra (o «sin dato»). @param {any} doc @param {string} id @param {unknown} valor */
function pintarCifra(doc, id, valor) {
  escribirCifra(doc, id, cifra(valor));
}

/** Lo que rodea a cada cifra de la linea: concuerda en numero y, sin cifra, antepone el rotulo. @param {any} doc @param {unknown} decide @param {unknown} trabajando */
function pintarLinea(doc, decide, trabajando) {
  const frases = frasesLinea(decide, trabajando);
  for (const clave of /** @type {const} */ (['decide', 'trabajando'])) {
    escribir(elemento(doc, `home-l-${clave}`), frases[clave].antes);
    escribir(elemento(doc, `home-d-${clave}`), frases[clave].despues);
  }
}

/**
 * Fecha y saludo de la hora de Bogota. Un instante invalido deja la fecha vacia y no toca el saludo.
 * @param {any} doc
 * @param {number} ahoraMs
 */
export function pintarReloj(doc, ahoraMs) {
  escribir(elemento(doc, 'home-fecha'), fechaBogota(ahoraMs));
  const partes = partesBogota(ahoraMs);
  const texto = partes === null ? '' : saludo(partes.hora);
  if (texto !== '') escribir(elemento(doc, 'home-saludo'), texto);
}

/**
 * Cifras de la linea y de la tarjeta de operacion; sin cifras, «sin dato». La traduccion de los contadores del monitor
 * a `{decide, trabajando}` la hace `cifrasDeMonitor` (home-modelo.mjs).
 * @param {any} doc
 * @param {{decide?: unknown, trabajando?: unknown} | null | undefined} cifras
 */
export function pintarCifras(doc, cifras) {
  pintarCifra(doc, 'home-c-decide', cifras?.decide);
  pintarCifra(doc, 'home-c-trabajando', cifras?.trabajando);
  pintarCifra(doc, 'home-op-trabajando', cifras?.trabajando);
  pintarCifra(doc, 'home-op-decide', cifras?.decide);
  pintarLinea(doc, cifras?.decide, cifras?.trabajando);
}

/** @param {any} doc @param {{codigo: string, titulo: string, estado: string}} fila */
function crearFila(doc, fila) {
  const li = doc.createElement('li');
  li.classList.add(claseHome('hm-fila'));
  li.appendChild(nuevo(doc, 'span', ['hm-cod'], fila.codigo === '' ? RAYA : fila.codigo));
  li.appendChild(nuevo(doc, 'span', ['hm-titulo'], fila.titulo === '' ? RAYA : fila.titulo));
  li.appendChild(nuevo(doc, 'span', ['hm-pil', CLASE_ESTADO.get(fila.estado) ?? 'hm-e-pausa'], TEXTO_ESTADO.get(fila.estado) ?? RAYA));
  return li;
}

/** Deja en la lista solo esas filas (o un renglon de aviso). @param {any} doc @param {any} lista @param {any[]} nuevos */
function reemplazar(doc, lista, nuevos) {
  while (lista.lastElementChild) lista.removeChild(lista.lastElementChild);
  for (const n of nuevos) lista.appendChild(n);
}

/**
 * Hasta 4 filas de proyectos y los cuatro conteos; sin resumen, «sin dato».
 * @param {any} doc
 * @param {ReturnType<typeof import('./home-modelo.mjs').resumenProyectos>} resumen
 */
export function pintarProyectos(doc, resumen) {
  const lista = elemento(doc, 'home-proyectos');
  const firma = resumen === null ? SIN_DATO : JSON.stringify(resumen.filas);
  if (FIRMAS.get(lista) !== firma || lista.lastElementChild === null) {
    const aviso = resumen === null ? SIN_DATO : SIN_PROYECTOS;
    const filas = resumen === null || resumen.filas.length === 0 ? [nuevo(doc, 'li', ['hm-fila', 'hm-vacio'], aviso)] : resumen.filas.map((f) => crearFila(doc, f));
    reemplazar(doc, lista, filas);
    FIRMAS.set(lista, firma);
  }
  for (const [estado, id] of ID_CONTEO) pintarCifra(doc, id, resumen?.conteo?.[estado]);
}

/** Estado de espera hasta la primera lectura (M3): cifras, conteos y lista dicen «cargando», no «sin dato». @param {any} doc */
export function pintarCargando(doc) {
  for (const id of ['home-c-decide', 'home-c-trabajando', 'home-op-trabajando', 'home-op-decide', ...ID_CONTEO.map(([, id]) => id)]) escribirCifra(doc, id, CARGANDO);
  pintarLinea(doc, null, null);
  pintarFranjaCargando(doc);
  const lista = elemento(doc, 'home-proyectos');
  if (FIRMAS.get(lista) !== CARGANDO || lista.lastElementChild === null) {
    reemplazar(doc, lista, [nuevo(doc, 'li', ['hm-fila', 'hm-vacio'], CARGANDO)]);
    FIRMAS.set(lista, CARGANDO);
  }
}

/** Escribe el aviso para el lector de pantalla en la region de estado (solo si cambia). @param {any} doc @param {string} texto */
export function pintarAnuncio(doc, texto) {
  escribir(elemento(doc, 'home-estado'), texto);
}

/**
 * Enlace «Continuar en ...»: visible solo con un ultimo tablero valido. Nunca redirige.
 * @param {any} doc
 * @param {unknown} ultimo
 */
export function pintarContinuar(doc, ultimo) {
  const el = elemento(doc, 'home-continuar');
  const c = textoContinuar(ultimo);
  if (c === null) {
    if (el.getAttribute('href') !== null) el.removeAttribute('href');
    escribir(el, '');
  } else {
    if (el.getAttribute('href') !== c.href) el.setAttribute('href', c.href);
    escribir(el, c.texto);
  }
  marcar(el, 'oculto', c === null);
}
