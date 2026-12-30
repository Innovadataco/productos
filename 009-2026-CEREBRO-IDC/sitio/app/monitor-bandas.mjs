// @ts-check
/**
 * Tablero por área (FORMA §9c.5): tres bandas, una píldora por proyecto en la columna de su estado. Al cambiar de estado
 * la MISMA píldora cambia de clase de columna y la banda cambia de clase de alto: el movimiento es de CSS (transition).
 */
import { elemento } from './dom.mjs';
import { ESTADOS_PROYECTO, bandasPorArea } from './monitor-modelo.mjs';
import { nuevo, escribir, atributoMv, grupo, ddmm, MAX_FILAS, CLASE_ESTADO } from './monitor-dom.mjs';

const RAYA = '—';

/** @type {WeakMap<object, {bandas: Map<string, any>, pastillas: Map<string, any>}>} */
const ESTADO = new WeakMap();

/** @param {any} doc */
function estadoDe(doc) {
  let e = ESTADO.get(doc);
  if (e === undefined) { e = { bandas: new Map(), pastillas: new Map() }; ESTADO.set(doc, e); }
  return e;
}

/** @param {any} doc @param {any} contenedor @param {string} area */
function crearBanda(doc, contenedor, area) {
  const seccion = nuevo(doc, 'section', ['mv-banda'], { 'aria-label': `Área ${area}` });
  const titulo = nuevo(doc, 'h3', ['mv-banda-t']);
  const lienzo = nuevo(doc, 'ul', ['mv-lienzo'], { 'aria-label': `Proyectos del área ${area}` });
  seccion.appendChild(titulo);
  seccion.appendChild(lienzo);
  contenedor.appendChild(seccion);
  return { seccion, titulo, lienzo };
}

/** @param {any} doc @param {string} id */
function crearPastilla(doc, id) {
  const li = nuevo(doc, 'li', ['mv-pila']);
  const boton = nuevo(doc, 'button', ['mv-pastilla'], { type: 'button', 'data-id': id });
  const pt = nuevo(doc, 'span', ['mv-pt']);
  const pf = nuevo(doc, 'span', ['mv-pf']);
  const pfd = nuevo(doc, 'span', ['mv-pfd']);
  pf.appendChild(nuevo(doc, 'span', ['mv-pfr'], {}, 'actualizado '));
  pf.appendChild(pfd);
  boton.appendChild(pt);
  li.appendChild(boton);
  return { li, boton, pt, pf, pfd, conFecha: false };
}

/** @param {any} p proyecto normalizado @returns {string} */
const rotuloPastilla = (p) => `${p.codigo || p.id} ${p.titulo || '—'}`.trim();

/** @param {any} refs @param {{proyecto: any, columna: number, fila: number}} it */
function actualizarPastilla(refs, it) {
  const p = it.proyecto;
  escribir(refs.pt, p.titulo || p.codigo || p.id || '—');
  // Una fila sin fecha (vacía o mal escrita) NO pinta la línea «actualizado —»: se quita y vuelve sola cuando la fecha vuelve.
  const fecha = ddmm(p.fecha);
  const conFecha = fecha !== RAYA;
  if (conFecha) escribir(refs.pfd, fecha);
  if (conFecha !== refs.conFecha) {
    if (conFecha) refs.boton.appendChild(refs.pf);
    else refs.pf.remove();
    refs.conFecha = conFecha;
  }
  const estado = ESTADOS_PROYECTO[it.columna].texto;
  atributoMv(refs.boton, 'aria-label', `${rotuloPastilla(p)}, ${estado}, ${conFecha ? `actualizado ${fecha}` : 'sin fecha'}`);
  grupo(refs.li, 'mv-col-', `mv-col-${it.columna}`);
  grupo(refs.li, 'mv-fil-', `mv-fil-${Math.min(it.fila, MAX_FILAS - 1)}`);
  grupo(refs.li, 'mv-e-', CLASE_ESTADO[/** @type {keyof typeof CLASE_ESTADO} */ (p.estado)]);
}

/**
 * @param {any} doc
 * @param {any[]} proyectos @param {string | null} filtro
 * @returns {Map<string, any>} elemento de cada pastilla por id (para el resaltado)
 */
export function pintarBandas(doc, proyectos, filtro) {
  const contenedor = elemento(doc, 'mv-bandas');
  const e = estadoDe(doc);
  const vigentes = new Set();
  const vistas = new Map();
  for (const banda of bandasPorArea(proyectos, filtro)) {
    const b = e.bandas.get(banda.area) ?? crearBanda(doc, contenedor, banda.area);
    e.bandas.set(banda.area, b);
    escribir(b.titulo, `${banda.area} · ${banda.items.length}`);
    grupo(b.lienzo, 'mv-alto-', `mv-alto-${Math.min(banda.alto, MAX_FILAS)}`);
    for (const it of banda.items) {
      const clave = `${banda.area}:${it.proyecto.id}`;
      let refs = e.pastillas.get(clave);
      if (refs === undefined) { refs = crearPastilla(doc, it.proyecto.id); e.pastillas.set(clave, refs); b.lienzo.appendChild(refs.li); }
      actualizarPastilla(refs, it);
      vigentes.add(clave);
      vistas.set(it.proyecto.id, refs.li);
    }
  }
  for (const [clave, refs] of [...e.pastillas]) {
    if (vigentes.has(clave)) continue;
    refs.li.remove();
    e.pastillas.delete(clave);
  }
  return vistas;
}
