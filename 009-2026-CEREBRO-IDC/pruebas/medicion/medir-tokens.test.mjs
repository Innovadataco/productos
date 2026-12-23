// Fase 5 de la medicion (tokens por rol): fuentes FICTICIAS pequeñas, la pasada de cada minuto y la reconstrucción bajo `time`, su JSON y su línea; sin dejar nada.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { leerArgumentos, medirTokens } from '../../scripts/medicion/medir-tokens.mjs';
import { crearTokensFicticios } from '../../scripts/medicion/fase-tokens.mjs';
import { lineaDeFase } from '../../scripts/medicion/informe.mjs';
import { crearTemporal, borrar } from '../recolector/apoyo/temporal.mjs';

test('argumentos: --salida absoluta limpia, enteros positivos y sin repetir; todo lo demás se rechaza', () => {
  assert.equal(leerArgumentos(['--salida', '/tmp/x', '--conversaciones', '3', '--lineas', '10']).ok, true);
  for (const mal of [[], ['--salida', 'relativa'], ['--salida', '/a/../b'], ['--salida', '/x', '--lineas', '0'], ['--salida', '/x', '--conversaciones', '2.5'], ['--salida', '/x', '--salida', '/y'], ['--salida', '/x', '--otra', '1'], ['--salida']]) {
    assert.equal(leerArgumentos(mal).ok, false, JSON.stringify(mal));
  }
});

test('fuentes ficticias: transcripciones con usage que cruzan dos meses y un log de roles, sin nada real', async () => {
  const dir = await crearTemporal('medicion-tokens-');
  try {
    const r = crearTokensFicticios({ raiz: dir, conversaciones: 3, lineas: 20, ahoraMs: Date.parse('2026-12-10T12:00:00Z') });
    assert.equal(fs.readdirSync(r.proyectos).length, 2);
    assert.equal(fs.readFileSync(r.sesionesLog, 'utf8').includes('ROL conv-ficticia-0'), true);
    assert.equal(r.bytes > 0, true);
  } finally { await borrar(dir); }
});

test('humo: la fase 5 con fuentes pequeñas termina, escribe su JSON, imprime una línea con cifras y no deja carpetas', async () => {
  const [tmp, salida] = [await crearTemporal('medicion-tokens-'), await crearTemporal('medicion-tokens-')];
  try {
    const lineas = [];
    const { valor } = { valor: leerArgumentos(['--salida', salida, '--tmp', tmp, '--conversaciones', '4', '--lineas', '200']).valor };
    const r = await medirTokens(valor, { escribir: (l) => lineas.push(l) });
    assert.equal(r.fase, 5);
    assert.equal(r.pasadaCodigo, 0);
    assert.equal(r.reconstruirCodigo, 0);
    assert.equal(r.primeraPasadaS > 0 && r.reconstruirS >= 0, true);
    assert.equal(r.pasadaRssMaxBytes > 0 && r.reconstruirRssMaxBytes > 0, true);
    assert.deepEqual(fs.readdirSync(salida), ['fase5-tokens.json']);
    assert.equal(lineas.length, 1);
    assert.equal(lineas[0], lineaDeFase(r));
    assert.match(lineas[0], /^fase 5 · tokens por rol · 4 conversaciones ficticias/);
    for (const ajeno of [tmp, salida, 'conv-ficticia']) assert.equal(lineas[0].includes(ajeno), false);
    assert.deepEqual(fs.readdirSync(tmp), [], 'la carpeta temporal de la medición se borró');
  } finally { await borrar(tmp); await borrar(salida); }
});
