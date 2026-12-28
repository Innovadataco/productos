// @ts-check
/** Lectura del campo `tokens` de monitor-5: tres formas (sin dato, calculando, completo) y nada de ceros inventados. Datos del fixture inventado. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { leerTokens } from '../../sitio/app/tokens-lectura.mjs';
import { leerMonitor } from '../../sitio/app/monitor-modelo.mjs';
import { TOKENS_MINUTOS } from '../../sitio/esquema/monitor-esquema.mjs';

const TEXTO = readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
const MIL = 1000;
/** @param {(t: any) => void} [mutar] @returns {any} copia del bloque `tokens` del fixture */
const tokens = (mutar) => { const t = JSON.parse(TEXTO).tokens; mutar?.(t); return t; };

test('leerTokens: el bloque completo del fixture se lee con sus cifras, en camelCase y sin campos de más', () => {
  const t = leerTokens(tokens());
  assert.equal(t?.calculando, false);
  assert.equal(t?.ahoraPorMinuto, 284 * MIL);
  assert.equal(t?.hoy.fecha, '2026-12-17');
  assert.equal(t?.hoy.porHora.length, 24);
  assert.deepEqual(Object.keys(t?.hoy.clases ?? {}), ['salida', 'entrada', 'cacheEscrita', 'cacheLeida']);
  assert.equal(t?.mes.mes, '2026-12');
  assert.equal(t?.mes.porDia.length, 31);
  assert.equal(t?.ultimoDato, '2026-12-17T23:58:00-05:00');
  assert.equal(t?.sinLeer, 0);
  assert.equal(t?.ultimos60Min?.length, TOKENS_MINUTOS);
  assert.deepEqual(t?.ultimos60Min, tokens().ultimos_60_min);
  assert.equal(Object.isFrozen(t), true);
});

test('leerTokens: «calculando» deja solo esa marca (nunca ceros) y null o ausente es «sin dato» (null)', () => {
  assert.deepEqual(leerTokens({ fuente: 'claude-code-mac', calculando: true }), { calculando: true });
  assert.equal(leerTokens(null), null);
  assert.equal(leerTokens(undefined), null);
});

test('leerTokens: lo que no cumple la forma del contrato es «sin dato», no una cifra a medias', () => {
  const malos = [
    ['fuente ajena', (/** @type {any} */ t) => { t.fuente = 'otra'; }],
    ['ahora negativo', (/** @type {any} */ t) => { t.ahora_por_minuto = -1; }],
    ['ahora decimal', (/** @type {any} */ t) => { t.ahora_por_minuto = 1.5; }],
    ['ahora como texto', (/** @type {any} */ t) => { t.ahora_por_minuto = '5'; }],
    ['23 horas', (/** @type {any} */ t) => { t.hoy.por_hora.pop(); }],
    ['27 días', (/** @type {any} */ t) => { t.mes.por_dia.length = 27; }],
    ['32 días', (/** @type {any} */ t) => { t.mes.por_dia.push(0, 0); }],
    ['falta una clase', (/** @type {any} */ t) => { delete t.hoy.clases.entrada; }],
    ['fecha rara', (/** @type {any} */ t) => { t.hoy.fecha = 'hoy'; }],
    ['mes raro', (/** @type {any} */ t) => { t.mes.mes = '2026-13'; }],
    ['sin_leer negativo', (/** @type {any} */ t) => { t.sin_leer = -1; }],
    ['sin_leer decimal', (/** @type {any} */ t) => { t.sin_leer = 1.5; }],
    ['sin_leer como texto', (/** @type {any} */ t) => { t.sin_leer = '2'; }],
    ['sin_leer ausente', (/** @type {any} */ t) => { delete t.sin_leer; }],
    ['calculando falso', () => null],
  ];
  for (const [nombre, mutar] of malos) {
    const t = tokens(/** @type {any} */ (mutar));
    if (nombre === 'calculando falso') { t.calculando = false; }
    assert.equal(leerTokens(t), null, String(nombre));
  }
  for (const raro of [7, 'x', [], true]) assert.equal(leerTokens(raro), null, JSON.stringify(raro));
});

test('leerTokens: `sin_leer` llega como `sinLeer` (entero ≥ 0) y «calculando» no lo lleva', () => {
  assert.equal(leerTokens(tokens((t) => { t.sin_leer = 7; }))?.sinLeer, 7);
  assert.equal('sinLeer' in (leerTokens({ fuente: 'claude-code-mac', calculando: true, sin_leer: 7 }) ?? {}), false);
});

test('leerMonitor: lleva `tokens` ya leído; si el bloque no vale, «sin dato» y el resto del monitor sigue', () => {
  const con = (/** @type {(o: any) => void} */ mutar) => { const o = JSON.parse(TEXTO); mutar(o); const r = leerMonitor(JSON.stringify(o)); assert.equal(r.ok, true); return /** @type {any} */ (r).monitor; };
  assert.equal(con(() => {}).tokens.ahoraPorMinuto, 284 * MIL);
  assert.equal(con((o) => { o.tokens = null; }).tokens, null);
  assert.deepEqual(con((o) => { o.tokens = { fuente: 'claude-code-mac', calculando: true }; }).tokens, { calculando: true });
  const roto = con((o) => { o.tokens.hoy.por_hora = [1]; });
  assert.equal(roto.tokens, null);
  assert.equal(roto.proyectos.length, 10);
  assert.equal(con((o) => { delete o.tokens; }).tokens, null);
});
