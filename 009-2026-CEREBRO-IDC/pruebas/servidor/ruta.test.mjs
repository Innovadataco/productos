// Servidor de producción: contención dentro de la raíz, enlaces simbólicos y archivos ocultos.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { symlink, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { arrancar, cerrar } from '../../servidor/servidor.mjs';
import { INDICE } from '../../servidor/constantes.mjs';
import { crearArchivoAcceso, crearRaiz, conServidor, iniciarSesion, pedir, pedirCrudo } from './ayuda.mjs';

let t;
before(async () => {
  t = await conServidor({
    [INDICE]: 'dentro',
    'app/a.mjs': 'ok',
    'foto.json': '{}',
    '.foto.json.tmp-123': '{}',
    '.git/config.json': 'x',
    'app/.oculto.html': 'x',
    'copia.html~': 'x',
    'viejo.html.tmp': 'x',
    'viejo.js.map': 'x',
    'viejo.html.swp': 'x',
    'archivo.map': 'x',
    '.html': 'x',
  });
  await writeFile(join(t.base, 'secreto.html'), 'FUERA');
  await mkdir(join(t.base, 'afuera'));
  await writeFile(join(t.base, 'afuera', 'x.html'), 'FUERA');
  await symlink(join(t.base, 'secreto.html'), join(t.raiz, 'enlace-fuera.html'));
  await symlink(join(t.raiz, INDICE), join(t.raiz, 'enlace-dentro.html'));
  await symlink(join(t.base, 'afuera'), join(t.raiz, 'carpeta-fuera'));
  await symlink(join(t.raiz, 'app'), join(t.raiz, 'carpeta-dentro'));
  await symlink(INDICE, join(t.raiz, 'relativo.html'));
  await symlink('nada-existe.html', join(t.raiz, 'roto.html'));
});
after(async () => { await t.cerrar(); });

test('4. rutas de escape codificadas o crudas dan 404', async () => {
  const rutas = [
    '/..', '/../secreto.html', '/app/../index.html', '/%2e%2e/secreto.html', '/%2E%2E/secreto.html',
    '/app/%2e%2e/index.html', '/..%2fsecreto.html', '/app%2fa.mjs', '/app%2Fa.mjs', '/app%5ca.mjs',
    '/app%5Ca.mjs', '/app\\a.mjs', '/\\index.html', '//index.html', '/app//a.mjs', '///',
    '/index.html%00', '/%00index.html', '/a%00.html', '/%01index.html', '/index%1f.html', '/%7findex.html',
    '/%', '/%zz', '/%e0%a4%a', '/index.html%', '/%c0%af', '/%2e', '/./index.html', '/%252e%252e/secreto.html',
    '/%C2%80index.html',
  ];
  for (const ruta of rutas) {
    const r = await pedir(t.puerto, ruta);
    assert.equal(r.estado, 404, ruta);
    assert.ok(!r.cuerpo.includes('FUERA') && !r.cuerpo.includes('dentro'), ruta);
  }
});

test('4b. caracteres de control crudos se rechazan sin servir nada', async () => {
  for (const crudo of ['/\u0000', '/a\u0001b', '/index.html\u007f', '/in dex.html']) {
    const r = await pedirCrudo(t.puerto, `GET ${crudo} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`);
    assert.ok([400, 404].includes(r.estado), `${JSON.stringify(crudo)} -> ${r.estado}`);
    assert.ok(r.encabezados['x-frame-options']);
    assert.ok(!r.cuerpo.includes('dentro'));
  }
});

test('4c. formas de petición raras (absoluta, asterisco, sin barra) dan 404 o 400, nunca archivo', async () => {
  for (const ruta of ['*', 'index.html', 'http://x/index.html', 'http://x/../secreto.html']) {
    const r = await pedir(t.puerto, ruta);
    assert.ok([400, 404].includes(r.estado), `${ruta} -> ${r.estado}`);
    assert.ok(!r.cuerpo.includes('dentro'));
  }
});

test('4d. enlaces hacia afuera y hacia adentro dan 404, también los rotos y relativos', async () => {
  for (const ruta of ['/enlace-fuera.html', '/enlace-dentro.html', '/relativo.html', '/roto.html']) {
    const r = await pedir(t.puerto, ruta);
    assert.equal(r.estado, 404, ruta);
    assert.ok(!r.cuerpo.includes('FUERA') && !r.cuerpo.includes('dentro'), ruta);
  }
});

test('4e. una carpeta intermedia que sea enlace da 404 (hacia afuera y hacia adentro)', async () => {
  assert.equal((await pedir(t.puerto, '/carpeta-fuera/x.html')).estado, 404);
  assert.equal((await pedir(t.puerto, '/carpeta-dentro/a.mjs')).estado, 404);
  assert.equal((await pedir(t.puerto, '/app/a.mjs')).estado, 200);
});

test('4f. los HEAD sobre enlaces también dan 404', async () => {
  assert.equal((await pedir(t.puerto, '/enlace-dentro.html', 'HEAD')).estado, 404);
});

test('4g. la raíz que es enlace no arranca', async () => {
  const s = await crearRaiz({ [INDICE]: 'x' });
  try {
    const enlace = join(s.base, 'enlace-raiz');
    await symlink(s.raiz, enlace);
    await assert.rejects(arrancar({ raiz: enlace, puerto: 0, acceso: await crearArchivoAcceso(s.base) }));
  } finally { await s.borrar(); }
});

test('4h. la raíz con enlace ya resuelto sí arranca y se cierra', async () => {
  const s = await crearRaiz({ [INDICE]: 'x' });
  const servidor = await arrancar({ raiz: s.raiz, puerto: 0, acceso: await crearArchivoAcceso(s.base) });
  try { await iniciarSesion(servidor.address().port); assert.equal((await pedir(servidor.address().port, '/')).estado, 200); } finally { await cerrar(servidor); await s.borrar(); }
});

test('8. segmentos que empiezan por punto, y .tmp, .map, .swp o ~, dan 404', async () => {
  const rutas = [
    '/.foto.json.tmp-123', '/.git/config.json', '/.git', '/app/.oculto.html', '/.html', '/%2efoto.json.tmp-123',
    '/copia.html~', '/viejo.html.tmp', '/viejo.js.map', '/viejo.html.swp', '/archivo.map',
  ];
  for (const ruta of rutas) assert.equal((await pedir(t.puerto, ruta)).estado, 404, ruta);
});

test('el archivo legítimo junto a los ocultos sigue sirviéndose', async () => {
  assert.equal((await pedir(t.puerto, '/foto.json')).estado, 200);
  assert.equal((await pedir(t.puerto, '/app/a.mjs')).cuerpo, 'ok');
});

test('un nombre muy largo da 404 y no tumba el servidor', async () => {
  assert.equal((await pedir(t.puerto, `/${'a'.repeat(300)}.html`)).estado, 404);
  assert.equal((await pedir(t.puerto, '/')).estado, 200);
});
