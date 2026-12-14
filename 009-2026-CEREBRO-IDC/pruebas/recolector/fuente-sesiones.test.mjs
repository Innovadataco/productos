import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { leerRolesSesion } from '../../recolector/fuente-sesiones.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { MINUTO_MS } from '../../recolector/constantes.mjs';

const AHORA = Date.parse('2027-01-15T15:00:00Z');
const MIN = MINUTO_MS;
const iso = (ms) => new Date(ms).toISOString();
const S1 = 'sesion-inventada-0001';
const S2 = 'sesion-inventada-0002';
const S3 = 'sesion-inventada-0003';

const linea = (id, clave, fecha = '2027-01-15 09:00:00') => `${fecha} ROL ${id} ${clave}`;
const escribirLog = (d, lineas) => { const a = path.join(d, 'sesiones.log'); fs.writeFileSync(a, `${lineas.join('\n')}\n`); return a; };
const pares = (r) => r.valor.map((s) => `${s.id}=${s.rol}`).sort();

test('sesiones.log: lee las lineas "<fecha> <hora> ROL <id> <clave>" con clave de la lista cerrada', async () => {
  await conTemporal(async (d) => {
    const archivo = escribirLog(d, [linea(S1, 'fabrica_inv'), linea(S2, 'lider'), linea(S3, 'desarrollo_cerebro')]);
    const r = await leerRolesSesion({ archivo });
    assert.equal(r.ok, true);
    assert.deepEqual(pares(r), [`${S1}=fabrica_inv`, `${S2}=lider`, `${S3}=desarrollo_cerebro`].sort());
    assert.ok(Object.isFrozen(r));
  });
});

test('sesiones.log: descarta lineas mal formadas y claves desconocidas, sin normalizar', async () => {
  await conTemporal(async (d) => {
    const archivo = escribirLog(d, [
      linea(S1, 'fabrica_pix'),
      linea(S1, 'Fabrica_PI'),
      linea(S1, 'fabrica pi'),
      linea(S1, 'Líder de Fábrica'),
      linea(S1, 'fabrica_pi extra'),
      `2027-01-15 09:00:00 ROL ${S1}`,
      `2027-01-15 09:00 ROL ${S1} lider`,
      `15-01-2027 09:00:00 ROL ${S1} lider`,
      `2027-01-15 09:00:00 rol ${S1} lider`,
      `2027-01-15  09:00:00 ROL ${S1} lider`,
      `2027-01-15 09:00:00 ROL id con espacios lider`,
      `2027-01-15 09:00:00 ROL ${'a'.repeat(65)} lider`,
      `basura sin formato`,
      '',
      linea(S2, 'desarrollo_pi'),
    ]);
    const r = await leerRolesSesion({ archivo });
    assert.deepEqual(pares(r), [`${S2}=desarrollo_pi`]);
  });
});

test('sesiones.log: para una misma sesion manda su ultima linea', async () => {
  await conTemporal(async (d) => {
    const archivo = escribirLog(d, [linea(S1, 'fabrica_pi'), linea(S2, 'lider'), linea(S1, 'desarrollo_pi'), `${linea(S2, 'lider_raro')}`]);
    const r = await leerRolesSesion({ archivo });
    assert.deepEqual(pares(r), [`${S1}=desarrollo_pi`, `${S2}=lider`].sort());
  });
});

test('sesiones.log: acepta fin de linea CRLF', async () => {
  await conTemporal(async (d) => {
    const archivo = path.join(d, 'sesiones.log');
    fs.writeFileSync(archivo, `${linea(S1, 'lider')}\r\n${linea(S2, 'fabrica_pi')}\r\n`);
    assert.equal((await leerRolesSesion({ archivo })).valor.length, 2);
  });
});

test('sesiones.log: ausente, vacio como carpeta o enlace da FUENTE; vacio de contenido da lista vacia', async () => {
  await conTemporal(async (d) => {
    fs.mkdirSync(path.join(d, 'carpeta.log'));
    fs.writeFileSync(path.join(d, 'real.log'), linea(S1, 'lider'));
    fs.symlinkSync(path.join(d, 'real.log'), path.join(d, 'enlace.log'));
    fs.writeFileSync(path.join(d, 'vacio.log'), '');
    for (const n of ['no-existe.log', 'carpeta.log', 'enlace.log']) {
      assert.deepEqual({ ...(await leerRolesSesion({ archivo: path.join(d, n) })) }, { ok: false, codigo: 'FUENTE' }, n);
    }
    assert.deepEqual({ ...(await leerRolesSesion({ archivo: 'relativo.log' })) }, { ok: false, codigo: 'FUENTE' });
    const vacio = await leerRolesSesion({ archivo: path.join(d, 'vacio.log') });
    assert.deepEqual([...vacio.valor], []);
  });
});

test('sesiones.log: de un archivo mayor de 4 MB solo se lee la cola, sin tomar una linea cortada', async () => {
  await conTemporal(async (d) => {
    const archivo = path.join(d, 'sesiones.log');
    const relleno = 'x'.repeat(5 * 1024 * 1024);
    fs.writeFileSync(archivo, `${linea(S3, 'fabrica_inv')}\n${relleno}\n${linea(S1, 'fabrica_pi')}\n`);
    const r = await leerRolesSesion({ archivo });
    assert.deepEqual(pares(r), [`${S1}=fabrica_pi`]);
  });
});
