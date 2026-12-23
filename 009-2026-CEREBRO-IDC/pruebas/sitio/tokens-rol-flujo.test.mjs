// @ts-check
/**
 * Las alertas de consumo anormal del monitor salen en «Flujo · mensajes» como filas rojas ENCIMA de la lista de la foto: texto
 * «⚠ Consumo anormal · <rol> · <hh>:00 · N× su promedio», hora a la izquierda, la más nueva arriba; sin alerta no hay fila.
 * Todo con textContent y clases (el documento falso lanza ante innerHTML y estilos en línea). El conteo de la cabecera no se toca.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { iniciarTokens } from '../../sitio/app/tokens-app.mjs';
import { crearDocFalso } from './doc-falso.mjs';

const TEXTO = readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
const ALERTAS = [
  { rol: 'lider', hora: '2026-12-15T05', veces: 5.2, tokens: 9_312_407, promedio: 1_804_113 },
  { rol: 'desarrollo_cerebro', hora: '2026-12-16T19', veces: 6, tokens: 7_215_902, promedio: 1_198_377 },
];
/** @param {(o: any) => void} [mutar] @returns {string} */
const monitor = (mutar) => { const o = JSON.parse(TEXTO); mutar?.(o); return JSON.stringify(o); };

/** @param {string} cuerpo */
async function montar(cuerpo) {
  const d = crearDocFalso();
  const { ciclo } = iniciarTokens({ doc: d.doc, pedir: async () => ({ ok: true, status: 200, headers: { get: () => null }, text: async () => cuerpo }), unaVez: () => () => {} });
  await ciclo.espera();
  return { ...d, lista: /** @type {any} */ (d.elementos.get('flujo-alertas')) };
}
const conAlertas = () => monitor((o) => { o.tokens.por_rol.alertas = ALERTAS; });
const sinAlertas = () => monitor((o) => { o.tokens.por_rol.alertas = []; });

test('con alertas: una fila roja por alerta, la más nueva arriba, con hora y el texto del panel', async () => {
  const { lista } = await montar(conAlertas());
  assert.equal(lista.clases.has('oculto'), false);
  assert.equal(lista.children.length, 2);
  const filas = Array.from(lista.children).map((li) => /** @type {any} */ ([li.children[0].textContent, li.children[1].textContent]));
  assert.deepEqual(filas, [
    ['16-12 19:00', '⚠ Consumo anormal · Desarrollo Cerebro · 19:00 · 6× su promedio'],
    ['15-12 05:00', '⚠ Consumo anormal · Líder de Fábrica · 05:00 · 5,2× su promedio'],
  ]);
  assert.equal(lista.children[0].clases.has('rr-fa'), true);
});

test('sin alertas: la lista queda vacía y oculta (no hay fila)', async () => {
  const { lista } = await montar(sinAlertas());
  assert.equal(lista.children.length, 0);
  assert.equal(lista.clases.has('oculto'), true);
});

test('sin por_rol en el monitor: tampoco hay fila ni error', async () => {
  const { lista } = await montar(monitor((o) => { delete o.tokens.por_rol; }));
  assert.equal(lista.children.length, 0);
  assert.equal(lista.clases.has('oculto'), true);
});

test('una lectura siguiente con otra lista reemplaza las filas y las reutiliza (sin duplicar)', async () => {
  let cuerpo = conAlertas();
  const d = crearDocFalso();
  /** @type {(() => void)[]} */ const siguientes = [];
  const { ciclo } = iniciarTokens({ doc: d.doc, pedir: async () => ({ ok: true, status: 200, headers: { get: () => null }, text: async () => cuerpo }), unaVez: (fn, ms) => { if (ms === 5000) siguientes.push(fn); return () => {}; } });
  await ciclo.espera();
  const lista = /** @type {any} */ (d.elementos.get('flujo-alertas'));
  const primera = lista.children[0];
  cuerpo = monitor((o) => { o.tokens.por_rol.alertas = ALERTAS.slice(0, 1); });
  /** @type {() => void} */ (siguientes.pop())();
  await ciclo.espera();
  assert.equal(lista.children.length, 1);
  assert.equal(lista.children[0], primera, 'se reutiliza el elemento');
  assert.match(lista.children[0].children[1].textContent, /Líder de Fábrica/);
});

test('el conteo de la cabecera de Flujo no suma las alertas: sigue siendo el de la foto', async () => {
  const { elementos } = await montar(conAlertas());
  assert.equal(elementos.get('flujo-conteo')?.textContent, '');
});
