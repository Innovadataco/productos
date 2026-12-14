// @ts-check
/** Panel de una caja: las filas clave/valor son una lista de definición (dl > dt + dd). Datos inventados. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { contenidoCaja } from '../../sitio/app/panel.mjs';
import { crearDocFalso, ElementoFalso } from './doc-falso.mjs';

const FILAS = /** @type {const} */ ([['Rol', 'Revisor ficticio'], ['Estado', 'activa'], ['Ahora', 'leyendo notas de prueba']]);

/** @param {ReadonlyArray<readonly [string, string]>} filas */
function armar(filas) {
  const { doc } = crearDocFalso();
  const cuerpo = new ElementoFalso('cuerpo');
  Object.defineProperty(cuerpo, 'escrituras', { value: [] });
  contenidoCaja({ filas, mensajes: [], items: [] })(cuerpo, doc);
  return cuerpo;
}
/** Todos los descendientes en orden. @param {any} el @returns {any[]} */
const todos = (el) => el.hijos.flatMap((/** @type {any} */ h) => [h, ...todos(h)]);
const etiqueta = (/** @type {any} */ e) => e.etiqueta;

test('panel: hay un dl y cada dt va seguido de exactamente un dd, con los mismos textos y orden', () => {
  const cuerpo = armar(FILAS);
  const dls = cuerpo.hijos.filter((/** @type {any} */ h) => etiqueta(h) === 'dl');
  assert.equal(dls.length, 1);
  const hojas = todos(dls[0]).filter((/** @type {any} */ e) => ['dt', 'dd'].includes(etiqueta(e)));
  assert.deepEqual(hojas.map(etiqueta), FILAS.flatMap(() => ['dt', 'dd']));
  assert.deepEqual(hojas.map((/** @type {any} */ e) => e.textContent), FILAS.flat());
  assert.deepEqual(hojas.map((/** @type {any} */ e) => [...e.clases]), FILAS.flatMap(() => [['panel-k'], ['panel-v']]));
});

test('panel: sin filas no hay dl', () => {
  assert.equal(todos(armar([])).filter((e) => etiqueta(e) === 'dl').length, 0);
});

test('panel: no queda span.panel-k ni span.panel-v', () => {
  const spans = todos(armar(FILAS)).filter((e) => etiqueta(e) === 'span');
  assert.equal(spans.length, 0);
});
