// @ts-check
/**
 * Pinta la gráfica apilada por rol, sus ejes y el desglose del panel «Por rol». Solo `textContent`, clases de la lista cerrada y
 * clases de paso `pc-N` para las alturas (la CSP no admite estilos en línea). Los nodos se reutilizan: un repintado con los mismos datos
 * no reinicia ninguna animación, y una altura nueva se anima con la transición de CSS.
 * El desglose es un bloque en el flujo de la página (no un globo flotante: la CSP no deja fijar su posición); se llena al pasar el cursor,
 * al enfocar o con el teclado (flechas, Inicio y Fin) y al tocar una columna.
 */
import { elemento, crear, poner, fijarClase, atributo } from './dom.mjs';
import { fijarPaso, ajustar, claseUnica } from './tokens-paso.mjs';
import { IDS_ROL } from './tokens-roles.mjs';

const CLASES_ROL = Object.freeze(IDS_ROL.map((id) => `rol-${id}`));
const MARCAS = Object.freeze([...CLASES_ROL, 'tk-c-salida', 'tk-c-entrada', 'tk-c-cache_escrita', 'tk-c-cache_leida', 'rr-alerta']);
export const AYUDA_DESGLOSE = 'Pase el cursor, toque una columna o use las flechas para ver el detalle.';

/**
 * @typedef {object} Ganchos
 * @property {(i: number) => void} columna una columna fue señalada (cursor, foco o toque)
 * @property {() => void} fuera el cursor salió de la gráfica
 */

/** @param {any} doc @param {Ganchos} ganchos @param {any} grafica */
function nuevaColumna(doc, ganchos, grafica) {
  const col = crear(doc, 'div', ['rr-col']);
  const indice = () => Array.from(grafica.children).indexOf(col);
  col.addEventListener('mouseenter', () => ganchos.columna(indice()));
  col.addEventListener('click', () => ganchos.columna(indice()));
  return col;
}

/** @param {any} col @param {{sin: boolean, hoy: boolean, alarma: boolean, segmentos: readonly {rol: string, paso: number}[]}} datos @param {any} doc */
function pintarColumna(col, datos, doc) {
  fijarClase(col, 'rr-sin', datos.sin);
  fijarClase(col, 'rr-hoy', datos.hoy);
  fijarClase(col, 'rr-alarma', datos.alarma);
  ajustar(col, datos.segmentos.length, () => crear(doc, 'div', ['rr-seg']));
  datos.segmentos.forEach((s, i) => {
    const seg = col.children[i];
    claseUnica(seg, CLASES_ROL, `rol-${s.rol}`);
    fijarPaso(seg, s.paso);
  });
}

/**
 * @param {any} doc
 * @param {{columnas: readonly any[], ejes: readonly string[], nombreAria: string}} m
 * @param {Ganchos} ganchos
 */
export function pintarGrafica(doc, m, ganchos) {
  const grafica = elemento(doc, 'rr-grafica');
  ajustar(grafica, m.columnas.length, () => nuevaColumna(doc, ganchos, grafica));
  m.columnas.forEach((c, i) => pintarColumna(grafica.children[i], c, doc));
  atributo(grafica, 'aria-label', `${m.nombreAria}. ${AYUDA_DESGLOSE}`);
  const ejes = elemento(doc, 'rr-ejes');
  ajustar(ejes, m.ejes.length, () => crear(doc, 'span'));
  m.ejes.forEach((e, i) => poner(ejes.children[i], e));
}

/** Engancha lo que no depende de los datos: salir de la gráfica y las flechas. @param {any} doc @param {Ganchos} ganchos @param {(d: number | 'inicio' | 'fin') => void} mover */
export function instalarGrafica(doc, ganchos, mover) {
  const grafica = elemento(doc, 'rr-grafica');
  grafica.addEventListener('mouseleave', () => ganchos.fuera());
  grafica.addEventListener('blur', () => ganchos.fuera());
  grafica.addEventListener('keydown', (/** @type {any} */ e) => {
    const paso = { ArrowRight: 1, ArrowLeft: -1, Home: 'inicio', End: 'fin' }[/** @type {string} */ (e?.key)];
    if (paso === undefined) return;
    e.preventDefault?.();
    mover(/** @type {any} */ (paso));
  });
}

/** Marca (o desmarca con null) la columna señalada. @param {any} doc @param {number | null} activa */
export function marcarActiva(doc, activa) {
  Array.from(elemento(doc, 'rr-grafica').children).forEach((col, i) => fijarClase(col, 'rr-activa', i === activa));
}

/**
 * El detalle de una columna (o la ayuda si no hay ninguna señalada).
 * @param {any} doc @param {readonly {texto: string, clase: string | null}[] | null} lineas
 */
export function pintarDesglose(doc, lineas) {
  const caja = elemento(doc, 'rr-desglose');
  const lista = lineas ?? [{ texto: AYUDA_DESGLOSE, clase: null }];
  ajustar(caja, lista.length, () => {
    const fila = crear(doc, 'div', ['rr-linea']);
    fila.appendChild(crear(doc, 'i', ['rr-marca']));
    fila.appendChild(crear(doc, 'span'));
    return fila;
  });
  lista.forEach((l, i) => {
    const fila = caja.children[i];
    fijarClase(fila, 'rr-g1', i === 0 && lineas !== null);
    claseUnica(fila.children[0], MARCAS, l.clase);
    fijarClase(fila.children[0], 'oculto', l.clase === null);
    poner(fila.children[1], l.texto);
  });
}
