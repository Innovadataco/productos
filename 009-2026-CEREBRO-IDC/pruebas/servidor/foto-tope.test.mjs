// Defecto del tope: foto.json se sirve hasta TAMANO_MAX_BYTES (1 MiB); los demás archivos siguen en 256 KiB.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { TOPE_ARCHIVO, TOPE_FOTO } from '../../servidor/constantes.mjs';
import { TAMANO_MAX_BYTES } from '../../sitio/esquema/esquema.mjs';
import { conServidor, pedir } from './ayuda.mjs';

const KIB = 1024;
/** JSON inventado del largo exacto pedido (relleno de «x» dentro de una cadena). */
const jsonDe = (bytes) => `{"relleno":"${'x'.repeat(bytes - '{"relleno":""}'.length)}"}`;

let t;
before(async () => {
  t = await conServidor({
    'index.html': '<h1>inicio</h1>',
    'foto.json': jsonDe(300 * KIB),
    'app/grande.json': jsonDe(TOPE_ARCHIVO + 1),
    'app/justo.json': jsonDe(TOPE_ARCHIVO),
  });
});
after(async () => { await t.cerrar(); });

test('TOPE_FOTO sale del esquema y TOPE_ARCHIVO sigue en 256 KiB', () => {
  assert.equal(TOPE_FOTO, TAMANO_MAX_BYTES);
  assert.equal(TOPE_FOTO, 1024 * KIB);
  assert.equal(TOPE_ARCHIVO, 256 * KIB);
});

test('un foto.json de 300 KiB se sirve completo con 200', async () => {
  const r = await pedir(t.puerto, '/foto.json');
  assert.equal(r.estado, 200);
  assert.equal(Buffer.byteLength(r.cuerpo), 300 * KIB);
  assert.equal(r.encabezados['content-length'], String(300 * KIB));
});

test('un foto.json de exactamente 1 MiB se sirve; de 1 MiB + 1 da 404', async () => {
  await writeFile(join(t.raiz, 'foto.json'), jsonDe(TOPE_FOTO));
  const justo = await pedir(t.puerto, '/foto.json');
  assert.equal(justo.estado, 200);
  assert.equal(Buffer.byteLength(justo.cuerpo), TOPE_FOTO);
  await writeFile(join(t.raiz, 'foto.json'), jsonDe(TOPE_FOTO + 1));
  const pasado = await pedir(t.puerto, '/foto.json');
  assert.equal(pasado.estado, 404);
  assert.equal(pasado.cuerpo, 'No encontrado');
});

test('un foto.json que es enlace simbólico da 404 aunque sea chico', async () => {
  await writeFile(join(t.base, 'real.json'), jsonDe(KIB));
  await rm(join(t.raiz, 'foto.json'));
  await symlink(join(t.base, 'real.json'), join(t.raiz, 'foto.json'));
  assert.equal((await pedir(t.puerto, '/foto.json')).estado, 404);
});

test('el tope de 256 KiB sigue valiendo para los otros archivos', async () => {
  assert.equal((await pedir(t.puerto, '/app/justo.json')).estado, 200);
  assert.equal((await pedir(t.puerto, '/app/grande.json')).estado, 404);
});

test('solo foto.json de la raíz usa el tope grande: una carpeta con ese nombre no lo hereda', async () => {
  const s = await conServidor({ 'app/foto.json': jsonDe(300 * KIB) });
  try { assert.equal((await pedir(s.puerto, '/app/foto.json')).estado, 404); } finally { await s.cerrar(); }
});
