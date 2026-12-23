// @ts-check
/** Lectura de `tokens.por_rol` (monitor-4): la forma completa del fixture inventado y cada forma inválida es «sin dato» (null). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { leerPorRol } from '../../sitio/app/tokens-rol-lectura.mjs';
import { leerTokens } from '../../sitio/app/tokens-lectura.mjs';

const TEXTO = readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
/** @param {(p: any) => void} [mutar] @returns {any} copia de `tokens.por_rol` del fixture */
const porRol = (mutar) => { const p = JSON.parse(TEXTO).tokens.por_rol; mutar?.(p); return p; };

test('leerPorRol: la forma completa del fixture se lee en camelCase, congelada y con sus 24 horas y 60 días', () => {
  const p = leerPorRol(porRol());
  assert.equal(p?.completoDesde, '2026-12-12');
  assert.equal(p?.umbral, 5);
  assert.equal(p?.horas.length, 24);
  assert.equal(p?.dias.length, 60);
  assert.equal(p?.dias.at(-1).fecha, '2026-12-17');
  assert.deepEqual(p?.dias[0].roles, {});
  assert.equal(p?.alertas.length, 1);
  assert.deepEqual(p?.alertas[0], { rol: 'lider', hora: '2026-12-17T23', veces: 5.2, tokens: 915002, promedio: 175962 });
  assert.deepEqual(p?.sinBase, ['fabrica_cerebro']);
  assert.equal(Object.isFrozen(p), true);
  assert.equal(Object.isFrozen(p?.dias[0]), true);
});

test('leerPorRol: «ahora» por rol y el total son los del contrato', () => {
  const p = leerPorRol(porRol());
  assert.deepEqual(p?.ahora, { lider: 171301, desarrollo_cerebro: 112699 });
});

test('leerPorRol: completo_desde null es válido (ningún día completo)', () => {
  assert.equal(leerPorRol(porRol((p) => { p.completo_desde = null; }))?.completoDesde, null);
});

test('leerPorRol: lo que no cumple la forma es null, nunca una cifra a medias', () => {
  const malos = /** @type {[string, (p: any) => void][]} */ ([
    ['rol fuera de lista en ahora', (p) => { p.ahora.intruso = 1; }],
    ['ahora negativo', (p) => { p.ahora.lider = -1; }],
    ['ahora decimal', (p) => { p.ahora.lider = 1.5; }],
    ['23 horas', (p) => { p.hoy_por_hora.pop(); }],
    ['hora con rol fuera de lista', (p) => { p.hoy_por_hora[0].intruso = [1, 1, 1, 1]; }],
    ['hora con 3 tipos', (p) => { p.hoy_por_hora[0].lider = [1, 1, 1]; }],
    ['hora con tipo negativo', (p) => { p.hoy_por_hora[0].lider = [1, -1, 1, 1]; }],
    ['hora con tipo sobre el tope', (p) => { p.hoy_por_hora[0].lider = [2 ** 50 + 1, 0, 0, 0]; }],
    ['59 días', (p) => { p.dias.pop(); }],
    ['día sin fecha', (p) => { delete p.dias[3].fecha; }],
    ['día con fecha rara', (p) => { p.dias[3].fecha = 'ayer'; }],
    ['día sin roles', (p) => { delete p.dias[3].roles; }],
    ['umbral 1', (p) => { p.umbral_veces = 1; }],
    ['umbral decimal', (p) => { p.umbral_veces = 2.5; }],
    ['umbral ausente', (p) => { delete p.umbral_veces; }],
    ['completo_desde raro', (p) => { p.completo_desde = '17-12'; }],
    ['completo_desde ausente', (p) => { delete p.completo_desde; }],
    ['alerta con rol fuera de lista', (p) => { p.alertas[0].rol = 'intruso'; }],
    ['alerta con hora rara', (p) => { p.alertas[0].hora = '2026-12-17'; }],
    ['alerta con veces de 2 decimales', (p) => { p.alertas[0].veces = 5.25; }],
    ['alertas no es arreglo', (p) => { p.alertas = {}; }],
    ['sin_base ausente', (p) => { delete p.sin_base; }],
    ['sin_base con rol fuera de lista', (p) => { p.sin_base = ['intruso']; }],
    ['sin_base con repetidos', (p) => { p.sin_base = ['lider', 'lider']; }],
    ['sin_base no es arreglo', (p) => { p.sin_base = 'lider'; }],
  ]);
  for (const [nombre, mutar] of malos) assert.equal(leerPorRol(porRol(mutar)), null, nombre);
  for (const raro of [undefined, null, 7, 'x', [], true]) assert.equal(leerPorRol(raro), null, JSON.stringify(raro));
});

test('leerPorRol: no deja pasar campos de más (títulos, rutas, ids) ni claves heredadas', () => {
  const p = leerPorRol(porRol((x) => { x.titulo = 'secreto'; x.dias[0].ruta = '/x'; x.alertas[0].id = 'z'; }));
  assert.equal(JSON.stringify(p).includes('secreto'), false);
  assert.equal(JSON.stringify(p).includes('"ruta"'), false);
  assert.equal('id' in (p?.alertas[0] ?? {}), false);
});

test('leerTokens: lleva `porRol`; si falta o no tiene la forma, `porRol` es null y el resto de tokens sigue igual', () => {
  const crudo = () => JSON.parse(TEXTO).tokens;
  assert.equal(leerTokens(crudo())?.porRol?.umbral, 5);
  const sin = crudo(); delete sin.por_rol;
  const t = leerTokens(sin);
  assert.equal(t?.calculando, false);
  assert.equal(t?.porRol, null);
  assert.equal(t?.ahoraPorMinuto, 284000);
  const roto = crudo(); roto.por_rol.dias.pop();
  assert.equal(leerTokens(roto)?.porRol, null);
  assert.equal(leerTokens(roto)?.hoy.fecha, '2026-12-17');
});

test('leerTokens: con «calculando» no hay `porRol`', () => {
  assert.equal('porRol' in (leerTokens({ fuente: 'claude-code-mac', calculando: true }) ?? {}), false);
});
