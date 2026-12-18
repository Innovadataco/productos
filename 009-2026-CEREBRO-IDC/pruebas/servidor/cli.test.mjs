// Servidor de producción: línea de comandos, silencio en la salida y arranque cerrado.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { writeFile, mkdir, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cuerpoLogin, iniciarSesion, USUARIO_PRUEBA, CLAVE_PRUEBA, NOMBRE_COOKIE, crearArchivoAcceso, crearRaiz, pedir, pedirCrudo } from './ayuda.mjs';
import { FOTO_BASE } from './ayuda-eventos.mjs';
import { arrancar } from '../../servidor/servidor.mjs';
import { INDICE } from '../../servidor/constantes.mjs';

const SERVIDOR = fileURLToPath(new URL('../../servidor/servidor.mjs', import.meta.url));
const ESPERA_MS = 10 * 1000;

function puertoLibre() {
  return new Promise((resolver, rechazar) => {
    const s = createServer();
    s.on('error', rechazar);
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolver(port)); });
  });
}

function correr(args) {
  return spawnSync(process.execPath, [SERVIDOR, ...args], { encoding: 'utf8', timeout: ESPERA_MS });
}

/** Lanza el servidor como hijo, espera la línea de arranque y devuelve cómo detenerlo por su PID. */
async function lanzar(raiz, puerto, acceso) {
  const hijo = spawn(process.execPath, [SERVIDOR, '--raiz', raiz, '--puerto', String(puerto), '--acceso', acceso], { stdio: ['ignore', 'pipe', 'pipe'] });
  const salida = { stdout: '', stderr: '' };
  hijo.stdout.on('data', (d) => { salida.stdout += d; });
  hijo.stderr.on('data', (d) => { salida.stderr += d; });
  const cerrado = new Promise((r) => hijo.on('close', (codigo, senal) => r({ codigo, senal })));
  const inicio = Date.now();
  while (!salida.stdout.includes('\n') && Date.now() - inicio < ESPERA_MS) await new Promise((r) => setTimeout(r, 20));
  const detener = async () => { hijo.kill('SIGTERM'); return cerrado; };
  return { hijo, salida, detener };
}

test('9. arranca con la línea exacta, y peticiones normales y malas no escriben nada', async () => {
  const t = await crearRaiz({ [INDICE]: 'hola', 'foto.json': FOTO_BASE });
  const puerto = await puertoLibre();
  const s = await lanzar(t.raiz, puerto, await crearArchivoAcceso(t.base));
  try {
    assert.equal(s.salida.stdout, `escuchando en 127.0.0.1:${puerto}\n`);
    const cookie = await iniciarSesion(puerto);
    assert.equal((await pedir(puerto, '/')).estado, 200);
    assert.equal((await pedir(puerto, '/nada.html')).estado, 404);
    assert.equal((await pedir(puerto, '/%2e%2e/%2e%2e/etc/passwd')).estado, 404);
    assert.equal((await pedir(puerto, '/', 'POST')).estado, 405);
    assert.equal((await pedirCrudo(puerto, 'BASURA\r\n\r\n')).estado, 400);
    assert.equal((await pedir(puerto, '/%')).estado, 404);
    assert.equal((await pedir(puerto, '/foto.json')).estado, 200);
    assert.equal((await pedir(puerto, '/', 'GET', { cookie: null })).estado, 401);
    assert.equal((await pedir(puerto, '/', 'GET', { cookie: `${NOMBRE_COOKIE}=!!!` })).estado, 401);
    assert.equal((await pedir(puerto, '/login', 'POST', { cookie: null, cuerpo: cuerpoLogin(USUARIO_PRUEBA, 'otra-clave-inventada') })).estado, 401);
    assert.equal((await pedir(puerto, '/logout', 'POST')).estado, 303);
    assert.equal((await pedir(puerto, '/foto.json', 'GET', { cookie })).estado, 401);
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(s.salida.stdout, `escuchando en 127.0.0.1:${puerto}\n`);
    assert.equal(s.salida.stderr, '');
    for (const secreto of [USUARIO_PRUEBA, CLAVE_PRUEBA, cookie.split('=')[1]]) {
      assert.ok(!s.salida.stdout.includes(secreto) && !s.salida.stderr.includes(secreto));
    }
  } finally {
    const fin = await s.detener();
    await t.borrar();
    assert.equal(fin.codigo, 0);
  }
});

test('9b. un error interno imprime solo un mensaje fijo, sin la ruta ni la raíz', async () => {
  const t = await crearRaiz({ 'index.html': 'x', 'ilegible-unico.html': 'x', 'foto.json': FOTO_BASE });
  const puerto = await puertoLibre();
  const s = await lanzar(t.raiz, puerto, await crearArchivoAcceso(t.base));
  try {
    await iniciarSesion(puerto);
    const { chmod } = await import('node:fs/promises');
    await chmod(join(t.raiz, 'ilegible-unico.html'), 0o000);
    assert.equal((await pedir(puerto, '/ilegible-unico.html')).estado, 500);
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(s.salida.stderr, 'error interno\n');
    assert.ok(!s.salida.stdout.includes('ilegible'));
  } finally {
    await s.detener();
    await t.borrar();
  }
});

test('opciones: faltante, sobrante, repetida, desconocida o con "=" no arrancan', async () => {
  const t = await crearRaiz({ 'index.html': 'x' });
  const ac = await crearArchivoAcceso(t.base);
  try {
    const casos = [
      [],
      ['--raiz', t.raiz],
      ['--puerto', '5090'],
      ['--raiz', t.raiz, '--puerto', '5090'],
      ['--raiz', t.raiz, '--acceso', ac],
      ['--puerto', '5090', '--acceso', ac],
      ['--raiz', t.raiz, '--puerto', '5090', '--acceso', ac, '--extra', 'x'],
      ['--raiz', t.raiz, '--puerto', '5090', '--puerto', '5091', '--acceso', ac],
      ['--raiz', t.raiz, '--raiz', t.raiz, '--acceso', ac],
      ['--raiz', t.raiz, '--puerto', '5090', '--acceso', ac, '--acceso', ac],
      [`--raiz=${t.raiz}`, '--puerto=5090', `--acceso=${ac}`],
      ['--raiz', t.raiz, '--puerto', '5090', '--acceso'],
      ['--raiz', t.raiz, '--host', '0.0.0.0', '--acceso', ac],
      ['--raiz', t.raiz, '--puerto', '5090', '--acceso', ac, 'suelto'],
      ['--raiz', '--puerto', '5090', '--acceso', ac],
      ['--raiz', t.raiz, '--puerto', '5090', '--acceso', 'relativa'],
    ];
    for (const args of casos) {
      const r = correr(args);
      assert.notEqual(r.status, 0, JSON.stringify(args));
      assert.ok(!r.stdout.includes('escuchando'), JSON.stringify(args));
      assert.ok(!r.stderr.includes(t.raiz), 'el mensaje no trae la ruta');
      assert.ok(r.stderr.length > 0 && r.stderr.length < 300);
    }
  } finally { await t.borrar(); }
});

test('puerto: no entero, fuera de 1024..65535 o con signo no arranca', async () => {
  const t = await crearRaiz({ 'index.html': 'x' });
  const ac = await crearArchivoAcceso(t.base);
  try {
    for (const p of ['0', '1023', '65536', '-1', '+5090', '5090.5', 'abc', '', '1e3', '0x1400', '99999999999999999999', ' 5090']) {
      const r = correr(['--raiz', t.raiz, '--puerto', p, '--acceso', ac]);
      assert.notEqual(r.status, 0, JSON.stringify(p));
      assert.ok(!r.stdout.includes('escuchando'), JSON.stringify(p));
    }
  } finally { await t.borrar(); }
});

test('raíz: relativa, inexistente, archivo o enlace no arranca; el mensaje no trae datos', async () => {
  const t = await crearRaiz({ 'index.html': 'x', 'f.txt': 'x' });
  const ac = await crearArchivoAcceso(t.base);
  try {
    const enlace = join(t.base, 'enlace');
    await symlink(t.raiz, enlace);
    for (const raiz of ['relativa', join(t.base, 'nada'), join(t.raiz, 'f.txt'), enlace]) {
      const r = correr(['--raiz', raiz, '--puerto', String(await puertoLibre()), '--acceso', ac]);
      assert.notEqual(r.status, 0, raiz);
      assert.ok(!r.stdout.includes('escuchando'));
      assert.ok(!r.stderr.includes(t.base), 'sin rutas en el mensaje');
    }
  } finally { await t.borrar(); }
});

test('si el puerto está ocupado, no arranca y sale con código distinto de 0', async () => {
  const t = await crearRaiz({ 'index.html': 'x' });
  const ocupante = createServer();
  await new Promise((r) => ocupante.listen(0, '127.0.0.1', r));
  try {
    const r = correr(['--raiz', t.raiz, '--puerto', String(ocupante.address().port), '--acceso', await crearArchivoAcceso(t.base)]);
    assert.notEqual(r.status, 0);
    assert.ok(!r.stdout.includes('escuchando'));
  } finally { ocupante.close(); await t.borrar(); }
});

test('6b. _headers ilegible, incompleto o raro: no arranca (función exportada)', async () => {
  const t = await crearRaiz({ [INDICE]: 'x' });
  const acceso = await crearArchivoAcceso(t.base);
  const base = [
    '/*',
    "  Content-Security-Policy: default-src 'self'",
    '  X-Frame-Options: DENY',
    '  Referrer-Policy: no-referrer',
    '  X-Content-Type-Options: nosniff',
    '  X-Robots-Tag: noindex',
    '  Strict-Transport-Security: max-age=1; includeSubDomains',
  ];
  const sin = (n) => base.filter((l) => !l.includes(n));
  const variantes = {
    'falta uno': sin('X-Robots-Tag').join('\n'),
    'falta HSTS': sin('Strict-Transport').join('\n'),
    'nombre fuera de la lista': [...base, '  Server: x'].join('\n'),
    'otro bloque': [...base, '/otra', '  X-Robots-Tag: x'].join('\n'),
    'sin bloque': base.slice(1).join('\n'),
    'repetido': [...base, '  X-Frame-Options: SAMEORIGIN'].join('\n'),
    'sin valor': [...sin('X-Robots-Tag'), '  X-Robots-Tag:'].join('\n'),
    'sangría de tabulador': base.map((l, i) => (i ? `\t${l.trim()}` : l)).join('\n'),
    'vacío': '',
    'comentario': ['# x', ...base].join('\n'),
    'valor con control': [...sin('X-Robots-Tag'), '  X-Robots-Tag: no\u0001index'].join('\n'),
  };
  try {
    for (const [nombre, texto] of Object.entries(variantes)) {
      const ruta = join(t.base, 'h.txt');
      await writeFile(ruta, texto);
      await assert.rejects(arrancar({ raiz: t.raiz, puerto: 0, acceso, rutaEncabezados: ruta }), nombre);
    }
    await assert.rejects(arrancar({ raiz: t.raiz, puerto: 0, acceso, rutaEncabezados: join(t.base, 'no-existe') }), 'inexistente');
    const buena = join(t.base, 'buena.txt');
    await writeFile(buena, `${base.join('\n')}\n`);
    const s = await arrancar({ raiz: t.raiz, puerto: 0, acceso, rutaEncabezados: buena });
    assert.equal((await pedir(s.address().port, '/')).encabezados['x-robots-tag'], 'noindex');
    s.close();
    s.closeAllConnections();
  } finally { await t.borrar(); }
});

test('el servidor no acepta la ruta de _headers por línea de comandos', async () => {
  const t = await crearRaiz({ 'index.html': 'x' });
  try {
    await mkdir(join(t.base, 'otro'));
    const r = correr(['--raiz', t.raiz, '--puerto', '5090', '--acceso', await crearArchivoAcceso(t.base), '--encabezados', join(t.base, 'otro')]);
    assert.notEqual(r.status, 0);
  } finally { await t.borrar(); }
});
