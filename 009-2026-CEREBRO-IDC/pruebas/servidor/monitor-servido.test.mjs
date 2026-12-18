// monitor.json se sirve como foto.json: mismo GET, no-store y cabeceras, tope de 256 KiB, sin enlaces ni traversal. Datos inventados.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { TOPE_ARCHIVO } from '../../servidor/constantes.mjs';
import { conServidor, pedir } from './ayuda.mjs';

const KIB = 1024;
const jsonDe = (bytes) => `{"relleno":"${'x'.repeat(bytes - '{"relleno":""}'.length)}"}`;

let t;
before(async () => {
  t = await conServidor({ 'index.html': '<h1>inicio</h1>', 'foto.json': '{"dato":1}', 'monitor.json': '{"esquema":"monitor-1"}', 'otro.json': '{"x":1}' });
});
after(async () => { await t.cerrar(); });

test('GET /monitor.json da 200 con las mismas cabeceras que foto.json (no-store, HSTS incluidas)', async () => {
  const m = await pedir(t.puerto, '/monitor.json');
  const f = await pedir(t.puerto, '/foto.json');
  assert.equal(m.estado, 200);
  assert.equal(m.cuerpo, '{"esquema":"monitor-1"}');
  assert.equal(m.encabezados['cache-control'], 'no-store');
  const sinLargo = (h) => Object.fromEntries(Object.entries(h).filter(([k]) => !['content-length', 'date', 'etag', 'last-modified'].includes(k)));
  assert.deepEqual(sinLargo(m.encabezados), sinLargo(f.encabezados));
});

test('HEAD /monitor.json no trae cuerpo; POST da 405', async () => {
  const h = await pedir(t.puerto, '/monitor.json', 'HEAD');
  assert.equal(h.estado, 200);
  assert.equal(h.cuerpo, '');
  assert.equal((await pedir(t.puerto, '/monitor.json', 'POST')).estado, 405);
});

test('sin el archivo, 404; justo en 256 KiB se sirve y un byte mas da 404', async () => {
  await rm(join(t.raiz, 'monitor.json'));
  assert.equal((await pedir(t.puerto, '/monitor.json')).estado, 404);
  await writeFile(join(t.raiz, 'monitor.json'), jsonDe(TOPE_ARCHIVO));
  assert.equal((await pedir(t.puerto, '/monitor.json')).estado, 200);
  await writeFile(join(t.raiz, 'monitor.json'), jsonDe(TOPE_ARCHIVO + 1));
  assert.equal((await pedir(t.puerto, '/monitor.json')).estado, 404);
});

test('un monitor.json que es enlace simbolico da 404; el traversal y los ocultos tambien', async () => {
  await rm(join(t.raiz, 'monitor.json'));
  await writeFile(join(t.base, 'real.json'), '{"a":1}');
  await symlink(join(t.base, 'real.json'), join(t.raiz, 'monitor.json'));
  assert.equal((await pedir(t.puerto, '/monitor.json')).estado, 404);
  for (const ruta of ['/%2e%2e/monitor.json', '/../monitor.json', '/.monitor.json', '/monitor.json/', '/historial/2027-01-15.json', '/monitor.json.tmp-1']) {
    assert.equal((await pedir(t.puerto, ruta)).estado, 404, ruta);
  }
});
