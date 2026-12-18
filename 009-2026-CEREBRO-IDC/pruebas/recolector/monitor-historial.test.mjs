// Almacen del historial del monitor (`<estado>/historial/AAAA-MM-DD.json`), todo en carpetas temporales con datos inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { crearHistorial } from '../../recolector/historial-monitor.mjs';
import { RETENCION_DIAS, MINUTO_MS, HORA_MS, DIA_MS } from '../../recolector/constantes.mjs';
import { conTemporal } from './apoyo/temporal.mjs';

const AHORA = Date.parse('2027-01-15T15:00:00Z');
const DIA = '2027-01-15';
const AVISO = 'aviso: historial ilegible';
const evento = (extra = {}) => ({ ms: AHORA - 5 * MINUTO_MS, proyecto: '009', tipo: 'COMMIT', etapa: 'INTEGRA', rol: 'desarrollo_cerebro', titulo: 'cambio inventado', ...extra });

/** Un estado temporal con modo 700 (como el real) y un almacen sobre el, con las lineas de aviso anotadas. */
async function conAlmacen(fn) {
  await conTemporal(async (d) => {
    const estado = path.join(d, 'estado');
    fs.mkdirSync(estado, { mode: 0o700 });
    const avisos = [];
    await fn({ estado, carpeta: path.join(estado, 'historial'), avisos, almacen: crearHistorial({ dir: estado, registrar: (l) => avisos.push(l) }) });
  });
}
const leerDia = (carpeta, dia = DIA) => JSON.parse(fs.readFileSync(path.join(carpeta, `${dia}.json`), 'utf8'));
const modo = (ruta) => fs.statSync(ruta).mode & 0o777;

test('crea la carpeta en modo 700 y escribe el archivo del dia en modo 600 con {version, eventos}', async () => {
  await conAlmacen(async ({ carpeta, almacen }) => {
    const r = await almacen.guardar({ eventos: [evento()], ahoraMs: AHORA });
    assert.deepEqual(r, { ok: true, escrito: true });
    assert.equal(modo(carpeta), 0o700);
    assert.equal(modo(path.join(carpeta, `${DIA}.json`)), 0o600);
    assert.deepEqual(leerDia(carpeta), { version: 1, eventos: [evento()] });
    assert.deepEqual(fs.readdirSync(carpeta), [`${DIA}.json`], 'sin temporales');
  });
});

test('solo guarda los eventos del dia de Bogota y solo reescribe si hubo eventos nuevos', async () => {
  await conAlmacen(async ({ carpeta, almacen }) => {
    const ayer = evento({ ms: AHORA - 11 * HORA_MS, titulo: 'de ayer' });
    await almacen.guardar({ eventos: [evento(), ayer], ahoraMs: AHORA });
    assert.deepEqual(leerDia(carpeta).eventos.map((e) => e.titulo), ['cambio inventado']);
    assert.equal(fs.existsSync(path.join(carpeta, '2027-01-14.json')), false);
    const ino = fs.statSync(path.join(carpeta, `${DIA}.json`)).ino;
    const otra = await almacen.guardar({ eventos: [evento(), ayer], ahoraMs: AHORA });
    assert.deepEqual(otra, { ok: true, escrito: false });
    assert.equal(fs.statSync(path.join(carpeta, `${DIA}.json`)).ino, ino, 'el archivo no se reescribio');
    const nuevo = await almacen.guardar({ eventos: [evento(), evento({ ms: AHORA - MINUTO_MS, titulo: 'otro' })], ahoraMs: AHORA });
    assert.equal(nuevo.escrito, true);
    assert.deepEqual(leerDia(carpeta).eventos.map((e) => e.titulo), ['otro', 'cambio inventado']);
  });
});

test('la mascara y la forma se aplican ANTES de escribir: ni id local, ni socket, ni UUID, ni campos de mas', async () => {
  await conAlmacen(async ({ carpeta, almacen }) => {
    const UUID = '123e4567-e89b-12d3-a456-426614174000';
    const sucio = {
      ...evento({ titulo: `sesion local_abcdef123456 y uds:/tmp/cc-socks/4242.sock y ${UUID}` }),
      sha: 'abc123abc123abc123abc123abc123abc123abc1', ruta: '/Users/inventado/archivo.txt', id: 'local_zzzzzzzzzz',
    };
    await almacen.guardar({ eventos: [sucio], ahoraMs: AHORA });
    const bytes = fs.readFileSync(path.join(carpeta, `${DIA}.json`), 'utf8');
    for (const crudo of ['local_abcdef', 'cc-socks', UUID, 'abc123abc123', '/Users', 'local_zzzz']) assert.ok(!bytes.includes(crudo), crudo);
    assert.equal(leerDia(carpeta).eventos[0].titulo, 'sesion [sesión] y [dirección] y [conector]');
    assert.deepEqual(Object.keys(leerDia(carpeta).eventos[0]), ['ms', 'proyecto', 'tipo', 'etapa', 'rol', 'titulo']);
  });
});

test('un evento que no valida (rol de Inversiones, titulo que nombra 008, tipo ajeno) no se escribe; los buenos si', async () => {
  await conAlmacen(async ({ carpeta, almacen }) => {
    const malos = [evento({ rol: 'fabrica_inv' }), evento({ titulo: 'de 008' }), evento({ tipo: 'SESION' }), evento({ proyecto: '008' }), { ms: 'x' }, null];
    await almacen.guardar({ eventos: [...malos, evento({ titulo: 'bueno' })], ahoraMs: AHORA });
    assert.deepEqual(leerDia(carpeta).eventos.map((e) => e.titulo), ['bueno']);
  });
});

test('poda de mas de 30 dias: el dia 31 se borra, el 30 y el 29 no; solo nombres exactos y archivos regulares', async () => {
  assert.equal(RETENCION_DIAS, 30);
  await conAlmacen(async ({ carpeta, almacen }) => {
    fs.mkdirSync(carpeta, { mode: 0o700 });
    const fuera = path.join(path.dirname(carpeta), 'objetivo-fuera.json');
    fs.writeFileSync(fuera, '{}');
    for (const n of ['2026-12-15.json', '2026-12-16.json', '2026-12-17.json', '2026-01-01.json.bak', 'notas.txt', '2026-1-5.json']) fs.writeFileSync(path.join(carpeta, n), '{}');
    fs.mkdirSync(path.join(carpeta, '2026-01-02.json'));
    fs.symlinkSync(fuera, path.join(carpeta, '2026-01-03.json'));
    await almacen.guardar({ eventos: [evento()], ahoraMs: AHORA });
    assert.deepEqual(fs.readdirSync(carpeta).sort(), [
      '2026-01-01.json.bak', '2026-01-02.json', '2026-01-03.json', '2026-1-5.json', '2026-12-16.json', '2026-12-17.json', `${DIA}.json`, 'notas.txt',
    ]);
    assert.ok(fs.lstatSync(path.join(carpeta, '2026-01-03.json')).isSymbolicLink(), 'el enlace no se toco');
    assert.equal(fs.readFileSync(fuera, 'utf8'), '{}', 'ni lo que apunta');
  });
});

test('la poda corre al arrancar y al cambiar de dia, no en cada guardado', async () => {
  await conAlmacen(async ({ carpeta, almacen }) => {
    await almacen.guardar({ eventos: [evento()], ahoraMs: AHORA });
    const viejo = path.join(carpeta, '2026-12-01.json');
    fs.writeFileSync(viejo, '{}');
    await almacen.guardar({ eventos: [evento({ titulo: 'otro' })], ahoraMs: AHORA + MINUTO_MS });
    assert.equal(fs.existsSync(viejo), true, 'mismo dia: no se poda');
    await almacen.guardar({ eventos: [evento({ ms: AHORA + DIA_MS - MINUTO_MS })], ahoraMs: AHORA + DIA_MS });
    assert.equal(fs.existsSync(viejo), false, 'otro dia: se poda');
    assert.equal(fs.existsSync(path.join(carpeta, '2027-01-16.json')), true);
  });
});

test('una carpeta con permisos de mas (755) se rechaza: nada se escribe y se avisa, sin lanzar', async () => {
  await conAlmacen(async ({ carpeta, avisos, almacen }) => {
    fs.mkdirSync(carpeta, { mode: 0o755 });
    fs.chmodSync(carpeta, 0o755);
    const r = await almacen.guardar({ eventos: [evento()], ahoraMs: AHORA });
    assert.deepEqual(r, { ok: false, escrito: false });
    assert.deepEqual(fs.readdirSync(carpeta), []);
    assert.deepEqual(avisos, [AVISO]);
  });
});

test('una carpeta que es un enlace simbolico, o un estado inexistente, se rechaza sin lanzar', async () => {
  await conAlmacen(async ({ estado, carpeta, avisos, almacen }) => {
    const real = path.join(path.dirname(estado), 'real');
    fs.mkdirSync(real, { mode: 0o700 });
    fs.symlinkSync(real, carpeta);
    assert.equal((await almacen.guardar({ eventos: [evento()], ahoraMs: AHORA })).ok, false);
    assert.deepEqual(fs.readdirSync(real), []);
    assert.deepEqual(avisos, [AVISO]);
    const sinEstado = crearHistorial({ dir: path.join(path.dirname(estado), 'no-existe') });
    assert.deepEqual(await sinEstado.guardar({ eventos: [evento()], ahoraMs: AHORA }), { ok: false, escrito: false });
  });
});

test('un JSON corrupto del dia se ignora con el aviso fijo y se rehace desde la memoria', async () => {
  await conAlmacen(async ({ carpeta, avisos, almacen }) => {
    await almacen.guardar({ eventos: [evento({ titulo: 'A' })], ahoraMs: AHORA });
    fs.writeFileSync(path.join(carpeta, `${DIA}.json`), '{ esto no es json');
    const r = await almacen.guardar({ eventos: [evento({ ms: AHORA - MINUTO_MS, titulo: 'B' })], ahoraMs: AHORA });
    assert.deepEqual(r, { ok: true, escrito: true });
    assert.deepEqual(avisos, [AVISO]);
    assert.deepEqual(leerDia(carpeta).eventos.map((e) => e.titulo), ['B', 'A']);
  });
});

test('un archivo del dia que pasa el tope de 512 KiB, con forma mala o con un evento invalido se ignora igual', async () => {
  await conAlmacen(async ({ carpeta, avisos, almacen }) => {
    fs.mkdirSync(carpeta, { mode: 0o700 });
    const ruta = path.join(carpeta, `${DIA}.json`);
    const casos = [
      `{"version":1,"eventos":[]}${' '.repeat(512 * 1024)}`, '{"version":2,"eventos":[]}', '{"version":1,"eventos":[{"ms":1}]}', '[]',
      JSON.stringify({ version: 1, eventos: [{ ...evento(), rol: 'fabrica_inv' }] }),
    ];
    for (const c of casos) {
      fs.writeFileSync(ruta, c);
      const r = await almacen.guardar({ eventos: [evento()], ahoraMs: AHORA });
      assert.equal(r.ok, true, c.slice(0, 30));
      assert.deepEqual(leerDia(carpeta).eventos, [evento()]);
    }
    assert.equal(avisos.length, casos.length);
  });
});

test('si el archivo del dia es un enlace simbolico no se toca ni se sigue', async () => {
  await conAlmacen(async ({ carpeta, avisos, almacen }) => {
    fs.mkdirSync(carpeta, { mode: 0o700 });
    const fuera = path.join(path.dirname(carpeta), 'fuera.json');
    fs.writeFileSync(fuera, 'intacto');
    fs.symlinkSync(fuera, path.join(carpeta, `${DIA}.json`));
    const r = await almacen.guardar({ eventos: [evento()], ahoraMs: AHORA });
    assert.deepEqual(r, { ok: false, escrito: false });
    assert.equal(fs.readFileSync(fuera, 'utf8'), 'intacto');
    assert.ok(fs.lstatSync(path.join(carpeta, `${DIA}.json`)).isSymbolicLink());
    assert.deepEqual(avisos, [AVISO]);
  });
});

test('topes del dia: 2000 eventos y 512 KiB, quedan los mas nuevos', async () => {
  await conAlmacen(async ({ carpeta, almacen }) => {
    const muchos = Array.from({ length: 2100 }, (_, i) => evento({ ms: AHORA - 5 * MINUTO_MS - i, titulo: `e${i}` }));
    await almacen.guardar({ eventos: muchos, ahoraMs: AHORA });
    const dia = leerDia(carpeta);
    assert.equal(dia.eventos.length, 2000);
    assert.equal(dia.eventos[0].titulo, 'e0');
    assert.equal(dia.eventos.at(-1).titulo, 'e1999');
  });
  await conAlmacen(async ({ carpeta, almacen }) => {
    const largos = Array.from({ length: 1900 }, (_, i) => evento({ ms: AHORA - 5 * MINUTO_MS - i, titulo: `${'y'.repeat(290)}${i}` }));
    await almacen.guardar({ eventos: largos, ahoraMs: AHORA });
    const bytes = fs.statSync(path.join(carpeta, `${DIA}.json`)).size;
    assert.ok(bytes <= 512 * 1024, String(bytes));
    assert.ok(leerDia(carpeta).eventos.length > 1000);
    assert.ok(leerDia(carpeta).eventos[0].titulo.endsWith('0'));
  });
});

test('entrada sin forma no lanza ni escribe', async () => {
  await conAlmacen(async ({ carpeta, almacen }) => {
    for (const malo of [undefined, null, {}, { eventos: 'x', ahoraMs: AHORA }, { eventos: [evento()], ahoraMs: 'x' }]) {
      assert.equal((await almacen.guardar(malo)).ok, false, JSON.stringify(malo));
    }
    assert.equal(fs.existsSync(carpeta) ? fs.readdirSync(carpeta).length : 0, 0);
  });
});

test('M2: pasado el tope de 2000 eventos, repetir los mismos datos no reescribe el archivo ni cambia su mtime', async () => {
  await conAlmacen(async ({ carpeta, almacen }) => {
    const muchos = Array.from({ length: 5 * 500 }, (_, i) => evento({ ms: AHORA - 5 * MINUTO_MS - i, titulo: `e${i}` }));
    assert.deepEqual(await almacen.guardar({ eventos: muchos, ahoraMs: AHORA }), { ok: true, escrito: true });
    const ruta = path.join(carpeta, `${DIA}.json`);
    const antes = fs.statSync(ruta);
    await new Promise((r) => { setTimeout(r, 30); });
    assert.deepEqual(await almacen.guardar({ eventos: muchos, ahoraMs: AHORA }), { ok: true, escrito: false });
    assert.equal(fs.statSync(ruta).mtimeMs, antes.mtimeMs);
    assert.equal(leerDia(carpeta).eventos.length, 2000);
    const mas = [evento({ ms: AHORA - MINUTO_MS, titulo: 'nuevo' }), ...muchos];
    assert.deepEqual(await almacen.guardar({ eventos: mas, ahoraMs: AHORA }), { ok: true, escrito: true });
    assert.equal(leerDia(carpeta).eventos[0].titulo, 'nuevo');
  });
});
