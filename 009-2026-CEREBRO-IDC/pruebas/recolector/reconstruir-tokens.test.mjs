// Reconstrucción de la historia por día (`principal.mjs --reconstruir-tokens AAAA-MM-DD`): idempotente, cruza meses, solo imprime conteos. Datos inventados.
import test from 'node:test';
import { SIN_RSS } from './apoyo/sin-rss.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { HORAS_HISTORIA } from '../../recolector/tokens-comun.mjs';
import { reconstruirTokens, TOPE_RSS_RECONSTRUCCION } from '../../recolector/reconstruir-tokens.mjs';
import { leerHistoria } from '../../recolector/historia-tokens.mjs';
import { leerHoras } from '../../recolector/historia-hora.mjs';
import { ejecutar } from '../../recolector/principal.mjs';
import { OPCIONES } from '../../recolector/config.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { instante, linea, montar } from './apoyo/transcripciones-tokens.mjs';

const HOY = instante(3, 10, 0);
const uso = (dia, hora, mes, sesion, id, clases) => linea({ ms: instante(dia, hora, 0, mes), id, req: `r-${id}`, sesion, uso: clases });

/** Dos conversaciones que cruzan noviembre y diciembre, el log con el rol de una, y la configuración mínima. */
function escenario(raiz) {
  const proyectos = path.join(raiz, 'proyectos');
  fs.mkdirSync(proyectos);
  montar(proyectos, [
    { conv: 'conv-r', lineas: [uso(29, 9, 11, 'conv-r', 'a', [1, 0, 0, 0]), uso(1, 9, 12, 'conv-r', 'b', [2, 0, 0, 0]), uso(3, 8, 12, 'conv-r', 'c', [4, 0, 0, 0])] },
    { carpeta: '-ficticio-cerebro', conv: 'conv-s', lineas: [uso(30, 9, 11, 'conv-s', 'd', [0, 3, 0, 0])] },
  ], HOY);
  const log = path.join(raiz, 'sesiones.log');
  fs.writeFileSync(log, '2026-11-29 09:00:00 ROL conv-r lider\n');
  return { proyectos, sesionesLog: log, historiaTokens: path.join(raiz, 'dia.jsonl') };
}
const leerDias = async (ruta) => (await leerHistoria(ruta)).valor.dias;

test('reconstruye desde la fecha hasta ayer, cruzando meses, con roles por la línea ROL o por la carpeta, y marca «reconstruido»', async () => {
  await conTemporal(async (raiz) => {
    const cfg = { ...escenario(raiz), reconstruirTokens: '2026-11-28' };
    const r = await reconstruirTokens({ rss: SIN_RSS, config: cfg, ahoraMs: HOY });
    assert.deepEqual({ ok: r.ok, ...r.valor }, { ok: true, dias: 5, conversaciones: 2, roles: 2 });
    const dias = await leerDias(cfg.historiaTokens);
    assert.deepEqual([...dias.keys()], ['2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02']);
    assert.deepEqual(dias.get('2026-11-29'), { lider: [1, 0, 0, 0] });
    assert.deepEqual(dias.get('2026-11-30'), { desarrollo_cerebro: [0, 3, 0, 0] });
    assert.deepEqual(dias.get('2026-12-01'), { lider: [2, 0, 0, 0] });
    assert.deepEqual(dias.get('2026-12-02'), {}, 'ayer sin consumo queda registrado vacío; hoy no se escribe');
    const lineas = fs.readFileSync(cfg.historiaTokens, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
    assert.equal(lineas.every((l) => l.origen === 'reconstruido'), true);
    assert.equal(fs.statSync(cfg.historiaTokens).mode & 0o777, 0o600);
    assert.equal((await leerHistoria(cfg.historiaTokens)).valor.completoDesde, '2026-11-28');
  });
});

test('es idempotente: la segunda corrida escribe 0 días y no cambia el archivo', async () => {
  await conTemporal(async (raiz) => {
    const cfg = { ...escenario(raiz), reconstruirTokens: '2026-11-28' };
    await reconstruirTokens({ rss: SIN_RSS, config: cfg, ahoraMs: HOY });
    const antes = fs.readFileSync(cfg.historiaTokens, 'utf8');
    const r = await reconstruirTokens({ rss: SIN_RSS, config: cfg, ahoraMs: HOY });
    assert.equal(r.valor.dias, 0);
    assert.equal(fs.readFileSync(cfg.historiaTokens, 'utf8'), antes);
  });
});

test('con archivos sin leer no escribe nada (una historia parcial no se arma)', async () => {
  await conTemporal(async (raiz) => {
    const cfg = { ...escenario(raiz), reconstruirTokens: '2026-11-28' };
    const ilegible = path.join(cfg.proyectos, 'proyecto-inventado-uno', 'conv-r.jsonl');
    fs.chmodSync(ilegible, 0o000);
    try {
      const r = await reconstruirTokens({ rss: SIN_RSS, config: cfg, ahoraMs: HOY });
      assert.equal(r.ok, false);
    } finally { fs.chmodSync(ilegible, 0o600); }
    assert.equal(fs.existsSync(cfg.historiaTokens), false);
  });
});

test('sin sesiones.log legible no reconstruye (todo caería en «otras»)', async () => {
  await conTemporal(async (raiz) => {
    const cfg = { ...escenario(raiz), reconstruirTokens: '2026-11-28' };
    fs.rmSync(cfg.sesionesLog);
    assert.equal((await reconstruirTokens({ rss: SIN_RSS, config: cfg, ahoraMs: HOY })).ok, false);
    assert.equal(fs.existsSync(cfg.historiaTokens), false);
  });
});

test('una fecha posterior a ayer no escribe nada', async () => {
  await conTemporal(async (raiz) => {
    const cfg = { ...escenario(raiz), reconstruirTokens: '2026-12-03' };
    const r = await reconstruirTokens({ rss: SIN_RSS, config: cfg, ahoraMs: HOY });
    assert.deepEqual({ ok: r.ok, dias: r.valor.dias }, { ok: true, dias: 0 });
  });
});

/** Los argumentos de `principal.mjs` con rutas inventadas dentro de `raiz`. */
function argumentos(raiz) {
  const e = escenario(raiz);
  const rutas = Object.fromEntries(OPCIONES.map((o) => [o, path.join(raiz, `ficticio${o}`)]));
  rutas['--sesiones-log'] = e.sesionesLog;
  rutas['--proyectos'] = e.proyectos;
  rutas['--estado'] = path.join(raiz, 'estado');
  fs.mkdirSync(rutas['--estado'], { recursive: true });
  rutas['--entrega'] = path.join(raiz, 'entrega');
  return Object.entries(rutas).flat();
}

test('por la línea de comandos: imprime solo conteos (ninguna ruta, id ni rol) y sale 0; sin --historia-tokens es CONFIG', async () => {
  await conTemporal(async (raiz) => {
    const salida = [];
    const base = argumentos(raiz);
    const args = [...base, '--reconstruir-tokens', '2026-11-28', '--historia-tokens', path.join(raiz, 'dia.jsonl')];
    const codigo = await ejecutar(args, { ahoraMs: HOY, escribir: (l) => salida.push(l) });
    assert.equal(codigo, 0);
    assert.deepEqual(salida, ['tokens reconstruidos · días: 5 · conversaciones: 2 · roles: 2']);
    for (const ajeno of ['conv-', raiz, 'lider', 'cerebro']) assert.equal(salida.join('').includes(ajeno), false, ajeno);
    const sin = await ejecutar([...base, '--reconstruir-tokens', '2026-11-28'], { ahoraMs: HOY, escribir: (l) => salida.push(l) });
    assert.equal(sin, 20, 'CONFIG: falta --historia-tokens');
    assert.equal(salida.length, 1);
  });
});

test('también arma la historia por hora con los últimos 15 días (horas cerradas), idempotente y en modo 600', async () => {
  await conTemporal(async (raiz) => {
    const cfg = { ...escenario(raiz), reconstruirTokens: '2026-11-28', historiaHora: path.join(raiz, 'hora.jsonl') };
    const r = await reconstruirTokens({ rss: SIN_RSS, config: cfg, ahoraMs: HOY });
    assert.deepEqual({ ok: r.ok, ...r.valor }, { ok: true, dias: 5, horas: 4, conversaciones: 2, roles: 2 });
    const horas = (await leerHoras(cfg.historiaHora)).valor;
    assert.deepEqual([...horas.keys()].sort(), ['2026-11-29T09', '2026-11-30T09', '2026-12-01T09', '2026-12-03T08']);
    assert.deepEqual(horas.get('2026-11-30T09'), { desarrollo_cerebro: 3 });
    assert.deepEqual(horas.get('2026-12-03T08'), { lider: 4 });
    assert.equal(fs.statSync(cfg.historiaHora).mode & 0o777, 0o600);
    const segunda = await reconstruirTokens({ rss: SIN_RSS, config: cfg, ahoraMs: HOY });
    assert.deepEqual({ dias: segunda.valor.dias, horas: segunda.valor.horas }, { dias: 0, horas: 0 });
  });
});

test('la reconstrucción de horas cubre 15 días aunque la fecha pedida sea reciente (lee también el mes anterior)', async () => {
  await conTemporal(async (raiz) => {
    const cfg = { ...escenario(raiz), reconstruirTokens: '2026-12-02', historiaHora: path.join(raiz, 'hora.jsonl') };
    const r = await reconstruirTokens({ rss: SIN_RSS, config: cfg, ahoraMs: HOY });
    assert.equal(r.ok, true);
    assert.equal((await leerHoras(cfg.historiaHora)).valor.has('2026-11-29T09'), true);
    assert.deepEqual([...(await leerHistoria(cfg.historiaTokens)).valor.dias.keys()], ['2026-12-02'], 'los días solo desde la fecha pedida');
  });
});

test('la memoria corta la reconstrucción con su propio tope (1 GiB, no los 256 MB de la pasada): todo o nada, y por debajo del tope lee con normalidad', async () => {
  await conTemporal(async (raiz) => {
    const cfg = { ...escenario(raiz), reconstruirTokens: '2026-11-28' };
    const mucha = await reconstruirTokens({ rss: SIN_RSS, config: cfg, ahoraMs: HOY, rss: () => TOPE_RSS_RECONSTRUCCION + 1 });
    assert.deepEqual(mucha, { ok: false, codigo: 'LECTURA' });
    assert.equal(fs.existsSync(cfg.historiaTokens), false, 'no escribió nada');
    const entre = await reconstruirTokens({ rss: SIN_RSS, config: cfg, ahoraMs: HOY, rss: () => 2 * 256 * 1024 * 1024 });
    assert.equal(entre.ok, true, 'más de 256 MB pero menos de 1 GiB: sigue');
    assert.equal(TOPE_RSS_RECONSTRUCCION, 1024 * 1024 * 1024);
  });
});

test('la historia por hora llega a 15 días atrás (no 8): una hora de hace 11 días entra y una de hace 20 no', async () => {
  await conTemporal(async (raiz) => {
    const cfg = { ...escenario(raiz), reconstruirTokens: '2026-11-10', historiaHora: path.join(raiz, 'hora.jsonl') };
    montar(cfg.proyectos, [{ conv: 'conv-vieja', lineas: [uso(22, 9, 11, 'conv-vieja', 'v1', [5, 0, 0, 0]), uso(13, 9, 11, 'conv-vieja', 'v2', [6, 0, 0, 0])] }], HOY);
    const r = await reconstruirTokens({ rss: SIN_RSS, config: cfg, ahoraMs: HOY });
    assert.equal(r.ok, true);
    const horas = (await leerHoras(cfg.historiaHora)).valor;
    assert.deepEqual(horas.get('2026-11-22T09'), { otras: 5 }, '11 días antes de HOY: dentro de los 15');
    assert.equal(horas.has('2026-11-13T09'), false, '20 días antes: fuera');
    assert.equal(HORAS_HISTORIA, 15 * 24);
  });
});
