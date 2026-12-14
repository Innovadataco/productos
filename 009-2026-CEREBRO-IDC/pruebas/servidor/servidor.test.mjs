// Servidor de producción: escucha, métodos, listado, MIME, encabezados, caché, errores, tiempos y tamaño.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, chmod, link } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { connect } from 'node:net';
import { join } from 'node:path';
import { arrancar, cerrar } from '../../servidor/servidor.mjs';
import { TEXTOS, TIEMPOS, TOPE_ARCHIVO, MAX_CONEXIONES, TIEMPO_SOCKET } from '../../servidor/constantes.mjs';
import { AUTORIZACION, crearArchivoAcceso, conServidor, pedir, pedirCrudo, encabezadosEsperados, NOMBRES_OBLIGATORIOS } from './ayuda.mjs';

const ARCHIVOS = {
  'index.html': '<h1>inicio</h1>',
  'app/a.mjs': 'export const a = 1;',
  'app/b.js': 'var b;',
  'estilos/c.css': 'body{}',
  'foto.json': '{"x":1}',
  'otro.txt': 'no',
  '_headers': '/*',
  'sin-extension': 'no',
  'pagina.HTML': 'mayúscula',
};
let t;
before(async () => { t = await conServidor(ARCHIVOS); });
after(async () => { await t.cerrar(); });

test('1. escucha solo en 127.0.0.1', () => {
  assert.equal(t.servidor.address().address, '127.0.0.1');
});

test('2. GET sirve; HEAD igual pero sin cuerpo; otros métodos dan 405 con Allow', async () => {
  const g = await pedir(t.puerto, '/');
  assert.equal(g.estado, 200);
  assert.equal(g.cuerpo, '<h1>inicio</h1>');
  const h = await pedir(t.puerto, '/', 'HEAD');
  assert.equal(h.estado, 200);
  assert.equal(h.cuerpo, '');
  assert.equal(h.encabezados['content-length'], String(g.cuerpo.length));
  for (const m of ['POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS', 'TRACE']) {
    const r = await pedir(t.puerto, '/', m);
    assert.equal(r.estado, 405, m);
    assert.equal(r.encabezados.allow, 'GET, HEAD', m);
  }
});

test('3. sin listado: / sirve index.html; carpetas dan 404 con o sin barra', async () => {
  for (const ruta of ['/app', '/app/', '/estilos', '/estilos/']) {
    assert.equal((await pedir(t.puerto, ruta)).estado, 404, ruta);
  }
});

test('3b. si falta index.html, / da 404', async () => {
  const s = await conServidor({ 'a.html': 'x' });
  try { assert.equal((await pedir(s.puerto, '/')).estado, 404); } finally { await s.cerrar(); }
});

test('5. MIME de lista cerrada con charset utf-8', async () => {
  const casos = [
    ['/index.html', 'text/html; charset=utf-8'],
    ['/app/a.mjs', 'text/javascript; charset=utf-8'],
    ['/app/b.js', 'text/javascript; charset=utf-8'],
    ['/estilos/c.css', 'text/css; charset=utf-8'],
    ['/foto.json', 'application/json; charset=utf-8'],
  ];
  for (const [ruta, tipo] of casos) {
    const r = await pedir(t.puerto, ruta);
    assert.equal(r.estado, 200, ruta);
    assert.equal(r.encabezados['content-type'], tipo, ruta);
  }
});

test('5b. otras extensiones, ninguna, _headers y mayúsculas dan 404', async () => {
  for (const ruta of ['/otro.txt', '/sin-extension', '/_headers', '/pagina.HTML']) {
    assert.equal((await pedir(t.puerto, ruta)).estado, 404, ruta);
  }
});

test('6. todas las respuestas llevan los cinco encabezados de sitio/_headers', async () => {
  const esperados = encabezadosEsperados();
  assert.equal(Object.keys(esperados).length, NOMBRES_OBLIGATORIOS.length);
  const respuestas = [
    await pedir(t.puerto, '/'),
    await pedir(t.puerto, '/no-existe.html'),
    await pedir(t.puerto, '/', 'POST'),
    await pedir(t.puerto, '/', 'HEAD'),
    await pedirCrudo(t.puerto, 'GET /\u0001 HTTP/1.1\r\nHost: x\r\n\r\n'),
  ];
  for (const r of respuestas) {
    for (const [nombre, valor] of Object.entries(esperados)) {
      assert.equal(r.encabezados[nombre], valor, `${r.estado} ${nombre}`);
    }
    if (r.estado !== 200) assert.equal(r.cuerpo, TEXTOS[r.estado], `cuerpo del ${r.estado}`);
    if (r.cuerpo !== '') assert.equal(r.encabezados['content-length'], String(Buffer.byteLength(r.cuerpo, 'utf8')), `largo del ${r.estado}`);
  }
});

test('7. Cache-Control: no-store en /foto.json y no-cache en lo demás', async () => {
  assert.equal((await pedir(t.puerto, '/foto.json')).encabezados['cache-control'], 'no-store');
  assert.equal((await pedir(t.puerto, '/foto.json?x=1')).encabezados['cache-control'], 'no-store');
  assert.equal((await pedir(t.puerto, '/index.html')).encabezados['cache-control'], 'no-cache');
  assert.equal((await pedir(t.puerto, '/app/a.mjs')).encabezados['cache-control'], 'no-cache');
});

test('10. sin Date, sin X-Powered-By ni Server; el 404 no contiene la ruta pedida', async () => {
  const ruta = '/secreto-unico-xyz.html';
  const r = await pedir(t.puerto, ruta);
  assert.equal(r.estado, 404);
  assert.ok(!r.cuerpo.includes('secreto-unico-xyz'));
  assert.equal(r.cuerpo, 'No encontrado');
  for (const h of ['date', 'x-powered-by', 'server', 'via']) assert.equal(r.encabezados[h], undefined, h);
  const ok = await pedir(t.puerto, '/');
  assert.equal(ok.encabezados.date, undefined);
});

test('10b. tiempos, tope de encabezados y keep-alive cortos', () => {
  const s = t.servidor;
  assert.ok(s.requestTimeout > 0 && s.requestTimeout === TIEMPOS.requestTimeout);
  assert.ok(s.headersTimeout > 0 && s.headersTimeout <= s.requestTimeout);
  assert.ok(s.keepAliveTimeout > 0 && s.keepAliveTimeout === TIEMPOS.keepAliveTimeout);
});

test('10c. encabezados desmedidos dan 431 con los encabezados de seguridad', async () => {
  const r = await pedirCrudo(t.puerto, `GET / HTTP/1.1\r\nHost: x\r\nX-Relleno: ${'a'.repeat(20000)}\r\n\r\n`);
  assert.equal(r.estado, 431);
  assert.equal(r.cuerpo, TEXTOS[431]);
  assert.ok(r.encabezados['x-frame-options']);
});

test('10d. una petición que no termina de llegar da 408 con encabezados', async () => {
  const s = await conServidor(ARCHIVOS, { tiempos: { requestTimeout: 400, headersTimeout: 300, connectionsCheckingInterval: 100 } });
  try {
    const r = await pedirCrudo(s.puerto, 'GET / HTTP/1.1\r\nHost: x\r\n');
    assert.equal(r.estado, 408);
    assert.ok(r.encabezados['x-frame-options']);
    assert.equal(r.cuerpo, TEXTOS[408]);
  } finally { await s.cerrar(); }
});

test('11. archivo mayor que el tope da 404; el del tope exacto se sirve', async () => {
  const s = await conServidor({});
  try {
    await writeFile(join(s.raiz, 'justo.json'), Buffer.alloc(TOPE_ARCHIVO, 0x20));
    await writeFile(join(s.raiz, 'grande.json'), Buffer.alloc(TOPE_ARCHIVO + 1, 0x20));
    assert.equal((await pedir(s.puerto, '/justo.json')).estado, 200);
    assert.equal((await pedir(s.puerto, '/grande.json')).estado, 404);
  } finally { await s.cerrar(); }
});

test('12. un error de lectura da 500 mínimo y el servidor sigue vivo', async () => {
  const s = await conServidor({ 'ilegible.html': 'x', 'index.html': 'ok' });
  try {
    await chmod(join(s.raiz, 'ilegible.html'), 0o000);
    const r = await pedir(s.puerto, '/ilegible.html');
    assert.equal(r.estado, 500);
    assert.equal(r.cuerpo, 'Error interno');
    assert.ok(r.encabezados['x-content-type-options']);
    assert.ok(!r.cuerpo.includes('ilegible'));
    assert.equal((await pedir(s.puerto, '/')).estado, 200);
  } finally { await chmod(join(s.raiz, 'ilegible.html'), 0o600); await s.cerrar(); }
});

test('el contenido servido es el del archivo, byte a byte (UTF-8)', async () => {
  const s = await conServidor({ 'u.html': 'ñandú ✓' });
  try {
    const res = await fetch(`http://127.0.0.1:${s.puerto}/u.html`, { headers: { Authorization: AUTORIZACION } });
    assert.equal(await res.text(), 'ñandú ✓');
  } finally { await s.cerrar(); }
});

test('cerrar() libera el puerto', async () => {
  const s = await conServidor({ 'index.html': 'x' });
  const { puerto } = s;
  await s.cerrar();
  await assert.rejects(pedir(puerto, '/'));
});

test('arrancar rechaza raíz relativa, inexistente, archivo o puerto fuera de rango', async () => {
  const s = await conServidor({ 'f.html': 'x' });
  try {
    for (const raiz of ['relativa/ruta', join(s.base, 'nada'), join(s.raiz, 'f.html'), '']) {
      await assert.rejects(arrancar({ raiz, puerto: 0, acceso: await crearArchivoAcceso(s.base) }), raiz);
    }
    for (const puerto of [-1, 65536, 1.5, '80', NaN]) {
      await assert.rejects(arrancar({ raiz: s.raiz, puerto, acceso: await crearArchivoAcceso(s.base) }), String(puerto));
    }
  } finally { await s.cerrar(); }
});

test('11b. el tope de archivo es 256 KiB', () => {
  assert.equal(TOPE_ARCHIVO, 256 * 1024);
});

test('arrancar no deja el oyente de error del arranque', async () => {
  const s = await conServidor({ 'index.html': 'x' });
  try { assert.equal(s.servidor.listenerCount('error'), 0); } finally { await s.cerrar(); }
});

test('B-1. un enlace duro a un archivo de afuera da 404; uno normal se sirve', async () => {
  const s = await conServidor({ 'normal.json': '{}' });
  try {
    await writeFile(join(s.base, 'externo.json'), 'FUERA');
    await link(join(s.base, 'externo.json'), join(s.raiz, 'duro.json'));
    const r = await pedir(s.puerto, '/duro.json');
    assert.equal(r.estado, 404);
    assert.ok(!r.cuerpo.includes('FUERA'));
    assert.equal((await pedir(s.puerto, '/normal.json')).estado, 200);
  } finally { await s.cerrar(); }
});

test('B-5. un FIFO con nombre .json da 404 sin colgarse', async () => {
  const s = await conServidor({ 'index.html': 'x' });
  try {
    execFileSync('mkfifo', [join(s.raiz, 'tuberia.json')]);
    const r = await Promise.race([
      pedir(s.puerto, '/tuberia.json'),
      new Promise((_, rechazar) => setTimeout(() => rechazar(new Error('colgado')), 3 * 1000)),
    ]);
    assert.equal(r.estado, 404);
  } finally { await s.cerrar(); }
});

test('B-2. límites por omisión: conexiones máximas y tiempo por socket', async () => {
  assert.equal(t.servidor.maxConnections, MAX_CONEXIONES);
  assert.equal(MAX_CONEXIONES, 200);
  assert.equal(t.servidor.timeout, TIEMPO_SOCKET);
  assert.ok(TIEMPO_SOCKET > 0);
});

function cierraAntesDe(socket, ms) {
  return new Promise((resolver) => {
    const reloj = setTimeout(() => resolver(false), ms);
    socket.on('close', () => { clearTimeout(reloj); resolver(true); });
    socket.on('error', () => {});
  });
}

test('B-2b. una conexión inactiva se cierra al pasar el tiempo límite del socket', async () => {
  const largo = 60 * 1000;
  const s = await conServidor({ 'index.html': 'x' }, {
    tiempos: { requestTimeout: largo, headersTimeout: largo, keepAliveTimeout: largo, socketTimeout: 300 },
  });
  try {
    const socket = connect({ port: s.puerto, host: '127.0.0.1' });
    assert.equal(await cierraAntesDe(socket, 5 * 1000), true);
    await writeFile(join(s.raiz, 'grande.json'), Buffer.alloc(TOPE_ARCHIVO, 0x20));
    const peticion = `GET /grande.json HTTP/1.1\r\nHost: x\r\nAuthorization: ${AUTORIZACION}\r\n\r\n`;
    const lento = connect({ port: s.puerto, host: '127.0.0.1' }, () => {
      lento.write(peticion.repeat(100));
      lento.pause();
    });
    await new Promise((r) => setTimeout(r, 1000));
    const abiertas = await new Promise((r) => s.servidor.getConnections((_, n) => r(n)));
    assert.equal(abiertas, 0);
    lento.destroy();
  } finally { await s.cerrar(); }
});

test('B-2c. por encima de maxConexiones se descartan las conexiones nuevas', async () => {
  const s = await conServidor({ 'index.html': 'x' }, { maxConexiones: 2 });
  const abiertos = [];
  try {
    for (let i = 0; i < 2; i += 1) {
      const c = connect({ port: s.puerto, host: '127.0.0.1' });
      await new Promise((r) => c.once('connect', r));
      abiertos.push(c);
    }
    await new Promise((r) => setTimeout(r, 100));
    const tercero = connect({ port: s.puerto, host: '127.0.0.1' });
    assert.equal(await cierraAntesDe(tercero, 3 * 1000), true);
  } finally { abiertos.forEach((c) => c.destroy()); await s.cerrar(); }
});
