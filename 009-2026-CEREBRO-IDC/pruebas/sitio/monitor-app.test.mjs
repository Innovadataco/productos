// @ts-check
/** Cableado del Mapa vivo con un documento falso: el movimiento reducido no pausa los datos y el filtro de un proyecto que se fue se limpia. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { iniciarMonitor } from '../../sitio/app/monitor-app.mjs';
import { crearDocMonitor } from './monitor-doc.mjs';

const TEXTO = readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');

/** @param {string} primero */
function montar(primero = TEXTO) {
  const d = crearDocMonitor();
  const e = { cuerpo: primero, pedidas: 0, temporizadores: /** @type {{fn: () => void, vivo: boolean}[]} */ ([]) };
  const { ciclo } = iniciarMonitor({
    doc: d.doc,
    pedir: async () => { e.pedidas += 1; const cuerpo = e.cuerpo; return { ok: true, status: 200, headers: { get: () => null }, text: async () => cuerpo }; },
    unaVez: (fn) => { const t = { fn, vivo: true }; e.temporizadores.push(t); return () => { t.vivo = false; }; },
  });
  return { d, e, ciclo };
}

test('el movimiento reducido es de la CSS: el ciclo arranca sin pausa y sigue sondeando', async () => {
  const { d, e, ciclo } = montar();
  await ciclo.espera();
  assert.equal(ciclo.pausada(), false);
  assert.notEqual(d.el('mv-pausa').textContent, 'Reanudar', 'el botón no quedó en modo pausa');
  assert.equal(e.temporizadores.filter((t) => t.vivo).length, 1);
});

test('si el proyecto filtrado ya no viene en la lectura, el filtro se limpia (el select vuelve a «Todos» y el recorrido a 5 filas)', async () => {
  const { d, e, ciclo } = montar();
  await ciclo.espera();
  d.el('mv-filtro').oyentes.change[0]({ target: { value: '009' } });
  assert.equal(d.el('mv-filas').hijos.length, 1);
  assert.equal(d.el('mv-filtro').value, '009');
  const o = JSON.parse(TEXTO);
  o.proyectos = o.proyectos.filter((/** @type {any} */ p) => p.id !== '009');
  e.cuerpo = JSON.stringify(o);
  await ciclo.leer();
  await ciclo.espera();
  assert.equal(d.el('mv-filtro').value, '');
  assert.equal(d.el('mv-filas').hijos.length, 4, 'ya sin filtro: las 4 filas que quedan');
  assert.equal(/FILTRO/.test(d.el('mv-rec-t').textContent), false);
});

test('pausar y reanudar desde el botón: el pie lo dice y el botón cambia de texto', async () => {
  const { d, ciclo } = montar();
  await ciclo.espera();
  d.el('mv-pausa').oyentes.click[0]();
  assert.match(d.el('mv-pie').textContent, /en pausa/);
  assert.equal(d.el('mv-pausa').textContent, 'Reanudar');
  d.el('mv-pausa').oyentes.click[0]();
  await ciclo.espera();
  assert.match(d.el('mv-pie').textContent, /se actualiza cada 5 s/);
});
