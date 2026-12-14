// @ts-check
/**
 * Defecto: la consola tenía un tope propio de 50 eventos y la foto real trae hasta EVENTOS_MAX (200):
 * la página decía «No se pudo leer la foto». Datos inventados, generados aquí.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EVENTOS_MAX } from '../../sitio/esquema/esquema.mjs';
import { validarFoto } from '../../sitio/esquema/validar.mjs';
import { armarConsola } from '../../sitio/app/consola.mjs';
import { armarVista } from '../../sitio/app/vista.mjs';
import { fotoGrafo, evento, AHORA_MS } from './foto-grafo.mjs';

/** n eventos válidos y distintos, de la hora más nueva a la más vieja. @param {number} n */
const eventos = (n) => Array.from({ length: n }, (_, i) => {
  const minutos = 10 * 60 + 19 - i;
  const hora = `${String(Math.floor(minutos / 60)).padStart(2, '0')}:${String(minutos % 60).padStart(2, '0')}`;
  return evento({ hora, tipo: 'SESION', de: 'lider', texto: `Evento inventado número ${i + 1}` });
});
/** @param {number} n */
const fotoCon = (n) => fotoGrafo((f) => { f.eventos = eventos(n); });

test('tope de eventos: una foto inventada de EVENTOS_MAX eventos pasa validarFoto y la consola trae todas las filas', () => {
  const r = validarFoto(JSON.stringify(fotoCon(EVENTOS_MAX)));
  assert.equal(r.ok, true);
  const consola = armarConsola(eventos(EVENTOS_MAX));
  assert.notEqual(consola, null);
  assert.equal(consola?.filas.length, EVENTOS_MAX);
});

test('tope de eventos: la vista completa de la página con EVENTOS_MAX eventos pinta y no cae en «No se pudo leer la foto»', () => {
  const v = armarVista(fotoCon(EVENTOS_MAX), AHORA_MS);
  assert.equal(v.ok, true);
  assert.equal(/** @type {any} */ (v).consola.filas.length, EVENTOS_MAX);
});

test('tope de eventos: EVENTOS_MAX + 1 lo rechazan validarFoto y armarConsola', () => {
  assert.equal(validarFoto(JSON.stringify(fotoCon(EVENTOS_MAX + 1))).ok, false);
  assert.equal(armarConsola(eventos(EVENTOS_MAX + 1)), null);
});

test('tope de eventos: consola.mjs no define un tope propio y toma EVENTOS_MAX del esquema', () => {
  const fuente = readFileSync(new URL('../../sitio/app/consola.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(fuente, /\b(?:const|let|var)\s+\w*EVENTOS\w*\s*=\s*\d/i);
  assert.doesNotMatch(fuente, /MAX_EVENTOS/);
  assert.match(fuente, /import\s*\{[^}]*\bEVENTOS_MAX\b[^}]*\}\s*from\s*'\.\.\/esquema\/esquema\.mjs'/);
});
