// Historia de tokens por día (`cerebro-tokens-dia.jsonl`): solo crece, modo 600, sin duplicar, sin reescribir. Datos inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { leerHistoria, agregarDias, filaValida } from '../../recolector/historia-tokens.mjs';
import { conTemporal } from './apoyo/temporal.mjs';

const fila = (fecha, roles = { lider: [1, 2, 3, 4] }, origen = 'recolector') => ({ fecha, roles, origen });
const modoDe = (ruta) => fs.statSync(ruta).mode & 0o777;

test('historia: sin archivo no hay días ni completo_desde; el directorio no se crea si falta', async () => {
  await conTemporal(async (raiz) => {
    const r = await leerHistoria(path.join(raiz, 'tokens-dia.jsonl'));
    assert.equal(r.ok, true);
    assert.equal(r.valor.completoDesde, null);
    assert.equal(r.valor.dias.size, 0);
    const sinDir = path.join(raiz, 'no-existe', 'tokens-dia.jsonl');
    assert.equal((await agregarDias(sinDir, [fila('2026-12-01')])).ok, false);
    assert.equal(fs.existsSync(path.join(raiz, 'no-existe')), false);
  });
});

test('historia: agregar crea el archivo modo 600 con una línea por día y completo_desde es la fecha más antigua', async () => {
  await conTemporal(async (raiz) => {
    const ruta = path.join(raiz, 'tokens-dia.jsonl');
    const r = await agregarDias(ruta, [fila('2026-12-03'), fila('2026-12-01', { otras: [5, 0, 0, 0] }, 'reconstruido'), fila('2026-12-02', {})]);
    assert.deepEqual({ ok: r.ok, escritas: r.valor }, { ok: true, escritas: 3 });
    assert.equal(modoDe(ruta), 0o600);
    assert.equal(fs.readFileSync(ruta, 'utf8').split('\n').filter(Boolean).length, 3);
    const h = (await leerHistoria(ruta)).valor;
    assert.equal(h.completoDesde, '2026-12-01');
    assert.deepEqual(h.dias.get('2026-12-01'), { otras: [5, 0, 0, 0] });
    assert.deepEqual(h.dias.get('2026-12-02'), {});
  });
});

test('historia: solo crece. Una fecha que ya está no se agrega, lo anterior no se reescribe y una línea corrupta se salta sin tocarla', async () => {
  await conTemporal(async (raiz) => {
    const ruta = path.join(raiz, 'tokens-dia.jsonl');
    const previo = `${JSON.stringify(fila('2026-12-01'))}\nesto no es json\n{"fecha":"2026-12-02","roles":{"intruso":[1,2,3,4]},"origen":"recolector"}\n`;
    fs.writeFileSync(ruta, previo, { mode: 0o600 });
    const h = (await leerHistoria(ruta)).valor;
    assert.deepEqual([...h.dias.keys()], ['2026-12-01'], 'la corrupta y la de rol ajeno no cuentan');
    const r = await agregarDias(ruta, [fila('2026-12-01', { lider: [9, 9, 9, 9] }), fila('2026-12-04')]);
    assert.equal(r.valor, 1, 'solo la fecha nueva');
    const despues = fs.readFileSync(ruta, 'utf8');
    assert.equal(despues.startsWith(previo), true, 'los bytes anteriores quedan intactos');
    assert.equal(despues.slice(previo.length), `${JSON.stringify(fila('2026-12-04'))}\n`);
    assert.equal((await agregarDias(ruta, [fila('2026-12-04')])).valor, 0, 'idempotente');
  });
});

test('historia: un enlace simbólico se rechaza al leer y al escribir, y un archivo con modo abierto no se escribe', async () => {
  await conTemporal(async (raiz) => {
    const real = path.join(raiz, 'real.jsonl');
    fs.writeFileSync(real, `${JSON.stringify(fila('2026-12-01'))}\n`, { mode: 0o600 });
    const enlace = path.join(raiz, 'enlace.jsonl');
    fs.symlinkSync(real, enlace);
    assert.equal((await leerHistoria(enlace)).ok, false);
    assert.equal((await agregarDias(enlace, [fila('2026-12-09')])).ok, false);
    assert.equal(fs.readFileSync(real, 'utf8').includes('2026-12-09'), false);
    fs.chmodSync(real, 0o644);
    assert.equal((await agregarDias(real, [fila('2026-12-09')])).ok, false, 'modo 644: no se escribe');
  });
});

test('historia: una fila válida lleva fecha real, roles de la lista con 4 enteros no todos en cero y un origen conocido', () => {
  assert.equal(filaValida(fila('2026-12-01')), true);
  assert.equal(filaValida(fila('2026-12-01', {})), true, 'un día sin consumo se registra');
  for (const mala of [
    fila('2026-13-01'), fila('ayer'), fila('2026-12-01', { intruso: [1, 0, 0, 0] }), fila('2026-12-01', { lider: [0, 0, 0, 0] }),
    fila('2026-12-01', { lider: [1, 2, 3] }), fila('2026-12-01', { lider: [1, 2, 3, -4] }), fila('2026-12-01', { lider: [1, 2, 3, 1.5] }),
    fila('2026-12-01', { lider: [1, 0, 0, 0] }, 'otro'), fila('2026-12-01', { lider: [2 ** 50 + 1, 0, 0, 0] }), { fecha: '2026-12-01', roles: {} }, null, 'x',
  ]) assert.equal(filaValida(mala), false, JSON.stringify(mala));
});
