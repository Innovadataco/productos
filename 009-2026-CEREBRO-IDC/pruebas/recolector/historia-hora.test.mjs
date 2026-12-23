// Historia de tokens por HORA (`cerebro-tokens-hora.jsonl`): se agrega al final, modo 600, y una vez al día se poda a 15 días por reemplazo atómico. Datos inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { leerHoras, agregarHoras, podarHoras, filaHoraValida } from '../../recolector/historia-hora.mjs';
import { conTemporal } from './apoyo/temporal.mjs';

const fila = (hora, roles = { lider: 100 }) => ({ hora, roles });
const modoDe = (ruta) => fs.statSync(ruta).mode & 0o777;

test('hora: sin archivo no hay horas; la carpeta no se crea si falta', async () => {
  await conTemporal(async (raiz) => {
    const r = await leerHoras(path.join(raiz, 'hora.jsonl'));
    assert.deepEqual({ ok: r.ok, n: r.valor.size }, { ok: true, n: 0 });
    assert.equal((await agregarHoras(path.join(raiz, 'no-existe', 'hora.jsonl'), [fila('2026-12-01T05')])).ok, false);
    assert.equal(fs.existsSync(path.join(raiz, 'no-existe')), false);
  });
});

test('hora: agregar crea el archivo modo 600, una línea por hora, sin duplicar y sin reescribir lo anterior; una línea corrupta se salta', async () => {
  await conTemporal(async (raiz) => {
    const ruta = path.join(raiz, 'hora.jsonl');
    const previo = `${JSON.stringify(fila('2026-12-01T05'))}\nno es json\n`;
    fs.writeFileSync(ruta, previo, { mode: 0o600 });
    const r = await agregarHoras(ruta, [fila('2026-12-01T05', { lider: 7 }), fila('2026-12-01T06', { otras: 3, lider: 1 }), fila('2026-12-01T06')]);
    assert.equal(r.valor, 1, 'solo la hora nueva, una vez');
    const despues = fs.readFileSync(ruta, 'utf8');
    assert.equal(despues.startsWith(previo), true);
    assert.equal(modoDe(ruta), 0o600);
    const horas = (await leerHoras(ruta)).valor;
    assert.deepEqual([...horas.keys()], ['2026-12-01T05', '2026-12-01T06']);
    assert.deepEqual(horas.get('2026-12-01T05'), { lider: 100 });
    assert.equal((await agregarHoras(ruta, [fila('2026-12-01T06')])).valor, 0, 'idempotente');
  });
});

test('hora: enlace simbólico y archivo con modo abierto se rechazan', async () => {
  await conTemporal(async (raiz) => {
    const real = path.join(raiz, 'real.jsonl');
    fs.writeFileSync(real, `${JSON.stringify(fila('2026-12-01T05'))}\n`, { mode: 0o600 });
    const enlace = path.join(raiz, 'enlace.jsonl');
    fs.symlinkSync(real, enlace);
    assert.equal((await leerHoras(enlace)).ok, false);
    assert.equal((await agregarHoras(enlace, [fila('2026-12-01T09')])).ok, false);
    assert.equal((await podarHoras(enlace, '2026-12-02T00')).ok, false);
    fs.chmodSync(real, 0o644);
    assert.equal((await agregarHoras(real, [fila('2026-12-01T09')])).ok, false);
  });
});

test('hora: una fila válida lleva hora real (AAAA-MM-DDTHH), roles de la lista con enteros ≥ 1 y nada más', () => {
  assert.equal(filaHoraValida(fila('2026-12-01T05')), true);
  for (const mala of [
    fila('2026-12-01T24'), fila('2026-12-01 05'), fila('2026-13-01T05'), fila('2026-12-01T05', {}), fila('2026-12-01T05', { intruso: 1 }),
    fila('2026-12-01T05', { lider: 0 }), fila('2026-12-01T05', { lider: 1.5 }), fila('2026-12-01T05', { lider: -1 }), fila('2026-12-01T05', { lider: [1, 2, 3, 4] }),
    fila('2026-12-01T05', { lider: 2 ** 50 + 1 }), { hora: '2026-12-01T05', roles: { lider: 1 }, extra: 1 }, null, 'x',
  ]) assert.equal(filaHoraValida(mala), false, JSON.stringify(mala));
});

test('poda: deja las horas desde el corte por reemplazo atómico (otro archivo, modo 600, sin temporales) y no toca nada si no hay qué podar', async () => {
  await conTemporal(async (raiz) => {
    const ruta = path.join(raiz, 'hora.jsonl');
    await agregarHoras(ruta, [fila('2026-12-01T05'), fila('2026-12-09T23'), fila('2026-12-10T00'), fila('2026-12-12T12')]);
    const inodoAntes = fs.statSync(ruta).ino;
    const r = await podarHoras(ruta, '2026-12-10T00');
    assert.deepEqual({ ok: r.ok, quitadas: r.valor }, { ok: true, quitadas: 2 });
    assert.deepEqual([...(await leerHoras(ruta)).valor.keys()], ['2026-12-10T00', '2026-12-12T12']);
    assert.notEqual(fs.statSync(ruta).ino, inodoAntes, 'se escribió aparte y se renombró, no se editó en sitio');
    assert.equal(modoDe(ruta), 0o600);
    assert.deepEqual(fs.readdirSync(raiz), ['hora.jsonl'], 'sin temporales');
    const inodo = fs.statSync(ruta).ino;
    assert.equal((await podarHoras(ruta, '2026-12-10T00')).valor, 0);
    assert.equal(fs.statSync(ruta).ino, inodo, 'sin nada que podar no se reescribe');
    assert.equal((await podarHoras(path.join(raiz, 'no-hay.jsonl'), '2026-12-10T00')).valor, 0);
  });
});
