// @ts-check
/**
 * Pinta el panel «Consumo de tokens» de Control de operación desde el modelo ya calculado (`modeloPanel`).
 * Todo texto va por `textContent`; las clases salen de la lista cerrada; alturas y anchos van por clases de paso (`pc-N`)
 * y la curva por atributos del SVG: nunca estilos desde el código. Los textos de la leyenda de la fuente son del HTML.
 */
import { elemento, crear, vaciar, poner, atributo, fijarClase } from './dom.mjs';
import { clasePaso } from './tokens-clases.mjs';
import { pintarAhora, pintarParcial } from './tokens-ahora.mjs';
import { despuesDelPrimerCuadro } from './numeros.mjs';
import { trazoChispa, DESPLAZA_PUNTA } from './tokens-modelo.mjs';
import { CARGANDO } from './tokens-formato.mjs';

/** Paso pintado de cada elemento y el que se quiere (el primer pintado parte de 0 y sube en el cuadro siguiente: así la barra se anima). */
const PINTADO = new WeakMap();
const QUERIDO = new WeakMap();

/** @param {any} el @param {number} paso */
function aplicarPaso(el, paso) {
  const previo = PINTADO.get(el);
  if (previo === paso) return;
  if (previo !== undefined) el.classList.remove(clasePaso(previo));
  el.classList.add(clasePaso(paso));
  PINTADO.set(el, paso);
}

/** @param {any} el @param {number} paso 0 a 100 */
function fijarPaso(el, paso) {
  QUERIDO.set(el, paso);
  if (PINTADO.has(el)) { aplicarPaso(el, paso); return; }
  aplicarPaso(el, 0);
  despuesDelPrimerCuadro(() => aplicarPaso(el, QUERIDO.get(el) ?? 0));
}

/** Deja `n` hijos del tipo que crea `nuevo`. @param {any} padre @param {number} n @param {() => any} nuevo */
function ajustar(padre, n, nuevo) {
  while (padre.childElementCount < n) padre.appendChild(nuevo());
  while (padre.childElementCount > n) padre.removeChild(padre.lastElementChild);
}

/** Una columna: su estado (hecha, actual o ninguno) y su altura. @param {any} col @param {{paso: number, clase: string}} datos */
function pintarColumna(col, datos) {
  for (const clase of ['hecha', 'actual']) fijarClase(col, clase, datos.clase === clase);
  fijarPaso(col, datos.paso);
}

/** @param {any} doc @param {string} id @param {{paso: number, clase: string}[]} columnas */
function pintarColumnas(doc, id, columnas) {
  const caja = elemento(doc, id);
  ajustar(caja, columnas.length, () => crear(doc, 'span', ['tk-col']));
  columnas.forEach((c, i) => pintarColumna(caja.children[i], c));
}

/** La composición del día en 4 clases: la barra y la leyenda. @param {any} doc @param {{id: string, nombre: string, texto: string, paso: number}[]} clases */
function pintarComposicion(doc, clases) {
  const barra = elemento(doc, 'tk-comp');
  const leyenda = elemento(doc, 'tk-leyenda');
  if (clases.length === 0) { vaciar(barra); vaciar(leyenda); return; }
  ajustar(barra, clases.length, () => crear(doc, 'span'));
  ajustar(leyenda, clases.length, () => {
    const item = crear(doc, 'span', ['tk-ley']);
    item.appendChild(crear(doc, 'i', ['tk-k']));
    item.appendChild(crear(doc, 'span'));
    return item;
  });
  clases.forEach((c, i) => {
    const tramo = barra.children[i];
    fijarClase(tramo, `tk-c-${c.id}`, true);
    fijarPaso(tramo, c.paso);
    const item = leyenda.children[i];
    fijarClase(item.children[0], `tk-c-${c.id}`, true);
    poner(item.children[1], `${c.nombre} ${c.texto}`);
  });
}

/** La curva de «Ahora»: línea, área y punta; sin dos lecturas no hay línea y sin ninguna no hay punta. @param {any} doc @param {readonly number[]} valores @param {boolean} hayDato */
function pintarChispa(doc, valores, hayDato) {
  const t = hayDato ? trazoChispa(valores) : null;
  atributo(elemento(doc, 'tk-trazo'), 'd', t?.linea ?? '');
  atributo(elemento(doc, 'tk-area'), 'd', t?.area ?? '');
  for (const id of ['tk-halo', 'tk-punta']) {
    const punto = elemento(doc, id);
    fijarClase(punto, 'oculto', t === null);
    if (t === null) continue;
    atributo(punto, 'cx', String(t.punta.x - DESPLAZA_PUNTA));
    atributo(punto, 'cy', String(t.punta.y));
  }
}

/** @param {any} doc @param {string} id @param {string} que @param {string} total */
function nombrar(doc, id, que, total) {
  atributo(elemento(doc, id), 'aria-label', `${que}: ${total}`);
}

/**
 * @param {any} doc
 * @param {ReturnType<typeof import('./tokens-modelo.mjs').modeloPanel>} panel
 * @param {unknown} tokens `monitor.tokens` (para la cifra «Ahora»)
 * @param {readonly number[]} serie lecturas de «Ahora» de esta pestaña (en memoria)
 */
export function pintarPanel(doc, panel, tokens, serie) {
  pintarAhora(elemento(doc, 'tk-ahora'), tokens);
  pintarParcial(elemento(doc, 'tk-parcial'), tokens);
  pintarChispa(doc, serie, panel.estado === 'dato');
  poner(elemento(doc, 'tk-hoy-total'), panel.hoy.total);
  pintarColumnas(doc, 'tk-hoy-cols', panel.hoy.columnas);
  fijarPaso(elemento(doc, 'tk-hoy-t'), panel.hoy.transcurrido);
  pintarComposicion(doc, panel.hoy.clases);
  poner(elemento(doc, 'tk-mes-nombre'), panel.mes.rotulo);
  poner(elemento(doc, 'tk-mes-total'), panel.mes.total);
  pintarColumnas(doc, 'tk-mes-cols', panel.mes.columnas);
  fijarPaso(elemento(doc, 'tk-mes-t'), panel.mes.transcurrido);
  poner(elemento(doc, 'tk-mes-fin'), panel.mes.columnas.length === 0 ? '' : String(panel.mes.columnas.length));
  poner(elemento(doc, 'tk-mes-pct'), panel.mes.porcentaje === null ? '' : `Transcurrido: ${panel.mes.porcentaje} % del mes · la barra mide contra el tiempo, no contra un tope`);
  nombrar(doc, 'tk-hoy', 'Consumo por hora de hoy', panel.hoy.total);
  nombrar(doc, 'tk-mes', 'Consumo por día del mes', panel.mes.total);
}

/** Hasta la primera lectura: «cargando», sin columnas ni cifras. @param {any} doc */
export function pintarCargando(doc) {
  for (const id of ['tk-hoy-total', 'tk-mes-total']) poner(elemento(doc, id), CARGANDO);
  poner(elemento(doc, 'tk-ahora'), CARGANDO);
}
