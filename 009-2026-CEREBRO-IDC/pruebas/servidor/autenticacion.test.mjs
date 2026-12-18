// Login propio: formulario, cookie de sesión, cierre de sesión, Origin, cuerpo acotado y caché.
import { test, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from 'node:net';
import { INDICE, LIMITE_FALLOS, SESION, TEXTOS } from '../../servidor/constantes.mjs';
import {
  ATRIBUTOS_COOKIE, NOMBRE_COOKIE, USUARIO_PRUEBA, CLAVE_PRUEBA, conServidor, cookieDe, cuerpoLogin, encabezadosEsperados, iniciarSesion, pedir, pedirCrudo,
} from './ayuda.mjs';

const ARCHIVOS = { [INDICE]: '<h1>privado</h1>', 'foto.json': '{"dato":1}', 'app/a.mjs': 'export const a = 1;', 'estilos/c.css': 'body{}' };
const HTML = { Accept: 'text/html,application/xhtml+xml' };
const MALA = cuerpoLogin(USUARIO_PRUEBA, 'otra-clave-inventada');
const ERRADO = cuerpoLogin('otro-usuario', CLAVE_PRUEBA);
const BUENA = cuerpoLogin(USUARIO_PRUEBA, CLAVE_PRUEBA);
const SIN = { cookie: null };
const PARED_INICIAL = Date.UTC(2026, 0, 1);
const entrar = (puerto, extra = {}) => pedir(puerto, '/login', 'POST', { ...SIN, cuerpo: BUENA, ...extra });
const NOMBRES_ESPERADOS = ['content-security-policy', 'x-frame-options', 'referrer-policy', 'x-content-type-options', 'x-robots-tag'];

let t;
before(async () => { t = await conServidor(ARCHIVOS, { limite: { maxFallos: 1000, ventanaMs: 60 * 1000 } }); });
after(async () => { await t.cerrar(); });

test('sin sesión: una navegación recibe 303 a /login; lo demás, 401 con cuerpo fijo y sin WWW-Authenticate', async () => {
  const nav = await pedir(t.puerto, '/', 'GET', { ...SIN, cabeceras: HTML });
  assert.equal(nav.estado, 303);
  assert.equal(nav.encabezados.location, '/login');
  assert.equal(nav.encabezados['www-authenticate'], undefined);
  const casos = [['/foto.json', 'GET'], ['/eventos', 'GET'], ['/app/a.mjs', 'GET'], ['/estilos/c.css', 'GET'], ['/', 'GET'], ['/', 'HEAD'], ['/login', 'HEAD'], ['/', 'POST'], ['/nada', 'GET']];
  for (const [ruta, metodo] of casos) {
    const r = await pedir(t.puerto, ruta, metodo, SIN);
    assert.equal(r.estado, 401, `${metodo} ${ruta}`);
    assert.equal(r.cuerpo, metodo === 'HEAD' ? '' : TEXTOS[401]);
    assert.equal(r.encabezados['www-authenticate'], undefined, `${metodo} ${ruta}`);
  }
});

test('sin sesión no se revela si el archivo existe: mismo 401 para ruta real, inexistente y de escape', async () => {
  const resp = [];
  for (const ruta of ['/foto.json', '/nada.json', '/%2e%2e/etc', '/app/a.mjs']) resp.push(await pedir(t.puerto, ruta, 'GET', SIN));
  for (const r of resp) assert.deepEqual([r.linea, r.cuerpo], [resp[0].linea, resp[0].cuerpo]);
});

test('Authorization Basic ya no autentica y no genera WWW-Authenticate', async () => {
  const basic = `Basic ${Buffer.from(`${USUARIO_PRUEBA}:${CLAVE_PRUEBA}`).toString('base64')}`;
  const r = await pedir(t.puerto, '/foto.json', 'GET', { ...SIN, cabeceras: { Authorization: basic } });
  assert.equal(r.estado, 401);
  assert.equal(r.encabezados['www-authenticate'], undefined);
});

test('GET /login sirve el formulario sin sesión; con sesión redirige a /', async () => {
  const r = await pedir(t.puerto, '/login', 'GET', SIN);
  assert.equal(r.estado, 200);
  assert.match(r.encabezados['content-type'], /^text\/html/);
  assert.ok(r.cuerpo.includes('<form method="post" action="/login">'));
  const con = await pedir(t.puerto, '/login', 'GET');
  assert.equal(con.estado, 303);
  assert.equal(con.encabezados.location, '/');
});

test('clave mala o usuario errado: 401 con el formulario y el mismo texto fijo; no dice cuál falló', async () => {
  const a = await pedir(t.puerto, '/login', 'POST', { ...SIN, cuerpo: MALA });
  const b = await pedir(t.puerto, '/login', 'POST', { ...SIN, cuerpo: ERRADO });
  const c = await pedir(t.puerto, '/login', 'POST', { ...SIN, cuerpo: 'basura' });
  for (const r of [a, b, c]) {
    assert.equal(r.estado, 401);
    assert.ok(r.cuerpo.includes('Usuario o clave incorrectos'));
    assert.ok(r.cuerpo.includes('<form method="post" action="/login">'));
    assert.equal(r.encabezados['set-cookie'], undefined);
    assert.equal(r.encabezados['www-authenticate'], undefined);
  }
  assert.deepEqual([a.cuerpo, a.encabezados], [b.cuerpo, b.encabezados]);
});

test('clave buena: 303 a / con la cookie del nombre y los 5 atributos exactos, valor de 32 bytes en base64url', async () => {
  const r = await entrar(t.puerto);
  assert.equal(r.estado, 303);
  assert.equal(r.encabezados.location, '/');
  const [par, ...atributos] = r.encabezados['set-cookie'].split('; ');
  assert.equal(atributos.join('; '), ATRIBUTOS_COOKIE);
  assert.match(par, new RegExp(`^${NOMBRE_COOKIE}=[A-Za-z0-9_-]{43}$`));
  assert.ok(!/domain/i.test(r.encabezados['set-cookie']));
  assert.equal(SESION.vigenciaMs, 12 * 60 * 60 * 1000);
  const otra = await entrar(t.puerto);
  assert.notEqual(cookieDe(otra), par, 'valor aleatorio distinto cada vez');
});

test('con la cookie, / y foto.json dan 200; una cookie de otro valor da 401', async () => {
  assert.equal((await pedir(t.puerto, '/', 'GET', { cabeceras: HTML })).estado, 200);
  assert.equal((await pedir(t.puerto, '/foto.json')).cuerpo, '{"dato":1}');
  const otra = `${NOMBRE_COOKIE}=${'A'.repeat(43)}`;
  assert.equal((await pedir(t.puerto, '/foto.json', 'GET', { cookie: otra })).estado, 401);
});

test('cookie mal formada o con varias __Host-cerebro cuenta como sin sesión', async () => {
  const buena = t.cookie;
  const valor = buena.split('=')[1];
  const malas = [
    `${buena}; ${buena}`, `${buena}; ${NOMBRE_COOKIE}=${'B'.repeat(43)}`, `${buena}; sinigual`, `${buena};;`, `${NOMBRE_COOKIE}=${valor}x`,
    `${NOMBRE_COOKIE}=${valor.slice(1)}`, `${NOMBRE_COOKIE}=`, `${NOMBRE_COOKIE}="${valor}"`, `${NOMBRE_COOKIE.toLowerCase()}=${valor}`, `x${buena}`,
  ];
  for (const c of malas) assert.equal((await pedir(t.puerto, '/foto.json', 'GET', { cookie: c })).estado, 401, c);
  assert.equal((await pedir(t.puerto, '/foto.json', 'GET', { cookie: `otra=1; ${buena}; z=2` })).estado, 200, 'otras cookies no estorban');
  assert.equal((await pedir(t.puerto, '/foto.json', 'GET', { cookie: null, cabeceras: { Cookie: `${buena}`, cookie: `${buena}` } })).estado, 401, 'dos cabeceras Cookie');
});

test('logout: borra la sesión del servidor, expira la cookie, limpia datos y manda a /login; la cookie vieja da 401', async () => {
  const cookie = await iniciarSesion(t.puerto);
  assert.equal((await pedir(t.puerto, '/foto.json', 'GET', { cookie })).estado, 200);
  const r = await pedir(t.puerto, '/logout', 'POST', { cookie });
  assert.equal(r.estado, 303);
  assert.equal(r.encabezados.location, '/login');
  assert.equal(r.encabezados['set-cookie'], `${NOMBRE_COOKIE}=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0`);
  assert.equal(r.encabezados['clear-site-data'], '"cache", "storage"');
  assert.ok(!r.encabezados['clear-site-data'].includes('cookies'), 'no borra las cookies de todo el sitio registrable');
  assert.equal((await pedir(t.puerto, '/foto.json', 'GET', { cookie })).estado, 401);
  await iniciarSesion(t.puerto, {});
});

test('logout sin sesión válida responde lo mismo', async () => {
  const con = await pedir(t.puerto, '/logout', 'POST');
  const sin = await pedir(t.puerto, '/logout', 'POST', SIN);
  const rara = await pedir(t.puerto, '/logout', 'POST', { cookie: `${NOMBRE_COOKIE}=${'C'.repeat(43)}` });
  for (const r of [sin, rara]) assert.deepEqual([r.linea, r.encabezados, r.cuerpo], [con.linea, con.encabezados, con.cuerpo]);
  await iniciarSesion(t.puerto);
});

test('Origin ajeno o ausente da 403 en login y logout; el Referer ya no sirve de respaldo', async () => {
  for (const ruta of ['/login', '/logout']) {
    const base = { ...SIN, cuerpo: BUENA };
    for (const origen of ['http://otro.example', 'null', 'http://x.evil.example', 'http://x:81', 'basura']) {
      assert.equal((await pedir(t.puerto, ruta, 'POST', { ...base, origen })).estado, 403, `${ruta} ${origen}`);
    }
    assert.equal((await pedir(t.puerto, ruta, 'POST', { ...base, origen: null })).estado, 403, `${ruta} sin Origin`);
    for (const referer of ['http://x/login', 'http://otro.example/login']) {
      assert.equal((await pedir(t.puerto, ruta, 'POST', { ...base, origen: null, cabeceras: { Referer: referer } })).estado, 403, `${ruta} solo Referer ${referer}`);
    }
    assert.equal((await pedir(t.puerto, ruta, 'POST', { ...base, origen: 'http://otro.example', cabeceras: { Referer: 'http://x/login' } })).estado, 403);
    assert.equal((await pedir(t.puerto, ruta, 'POST', { ...base, origen: 'http://x' })).estado, 303, 'Origin del mismo host sigue valiendo');
  }
});

test('el 403 (Origin ajeno) y el 400 (Content-Type ajeno) cierran la conexión', async () => {
  const viva = { Connection: 'keep-alive' };
  const origen = await pedir(t.puerto, '/login', 'POST', { ...SIN, cuerpo: BUENA, origen: 'http://otro.example', cabeceras: viva });
  const logout = await pedir(t.puerto, '/logout', 'POST', { origen: 'http://otro.example', cabeceras: viva });
  const tipo = await pedir(t.puerto, '/login', 'POST', { ...SIN, cuerpo: BUENA, cabeceras: { ...viva, 'Content-Type': 'application/json' } });
  assert.deepEqual([origen.estado, logout.estado, tipo.estado], [403, 403, 400]);
  for (const r of [origen, logout, tipo]) assert.equal(r.encabezados.connection, 'close', String(r.estado));
});

test('Origin «null» (lo manda Chromium con Referrer-Policy no-referrer) vale solo con Sec-Fetch-Site: same-origin', async () => {
  const con = (sitio) => ({ ...SIN, cuerpo: BUENA, origen: 'null', cabeceras: sitio === null ? {} : { 'Sec-Fetch-Site': sitio } });
  assert.equal((await pedir(t.puerto, '/login', 'POST', con('same-origin'))).estado, 303);
  for (const sitio of ['cross-site', 'same-site', 'none', null]) assert.equal((await pedir(t.puerto, '/login', 'POST', con(sitio))).estado, 403, String(sitio));
  assert.equal((await pedir(t.puerto, '/logout', 'POST', { ...SIN, origen: 'null', cabeceras: { 'Sec-Fetch-Site': 'same-origin' } })).estado, 303);
  for (const ruta of ['/login', '/logout']) {
    const base = { ...SIN, cuerpo: BUENA, origen: 'null' };
    assert.equal((await pedir(t.puerto, ruta, 'POST', { ...base, cabeceras: { 'Sec-Fetch-Site': 'cross-site' } })).estado, 403, `${ruta} null + cross-site`);
    assert.equal((await pedir(t.puerto, ruta, 'POST', base)).estado, 403, `${ruta} null sin Sec-Fetch-Site`);
  }
  assert.equal((await pedir(t.puerto, '/logout', 'POST', { ...SIN, origen: 'null', cabeceras: { 'Sec-Fetch-Site': 'cross-site' } })).estado, 403);
  assert.equal((await pedir(t.puerto, '/login', 'POST', { ...SIN, cuerpo: BUENA, origen: 'http://otro.example', cabeceras: { 'Sec-Fetch-Site': 'same-origin' } })).estado, 403, 'un Origin ajeno no se salva');
});

test('un login con Origin ajeno no crea sesión ni cuenta como fallo', async () => {
  const r = await pedir(t.puerto, '/login', 'POST', { ...SIN, cuerpo: BUENA, origen: 'http://otro.example' });
  assert.equal(r.estado, 403);
  assert.equal(r.encabezados['set-cookie'], undefined);
  const o = await pedir(t.puerto, '/logout', 'POST', { cookie: t.cookie, origen: 'http://otro.example' });
  assert.equal(o.estado, 403);
  assert.equal((await pedir(t.puerto, '/foto.json')).estado, 200, 'el logout falso no mató la sesión');
});

test('un cuerpo de 3 KiB se corta con 413; uno de 2 KiB exactos se lee; Content-Type ajeno da 400', async () => {
  const grande = `usuario=a&clave=${'x'.repeat(3 * 1024)}`;
  const r = await pedir(t.puerto, '/login', 'POST', { ...SIN, cuerpo: grande });
  assert.equal(r.estado, 413);
  assert.equal(r.encabezados['cache-control'], 'no-store');
  const justo = `usuario=a&clave=${'x'.repeat(SESION.cuerpoMax - 'usuario=a&clave='.length)}`;
  assert.equal(Buffer.byteLength(justo), 2048);
  assert.equal((await pedir(t.puerto, '/login', 'POST', { ...SIN, cuerpo: justo })).estado, 401);
  const mas = await pedir(t.puerto, '/login', 'POST', { ...SIN, cuerpo: `${justo}x` });
  assert.equal(mas.estado, 413);
  const tipo = await pedir(t.puerto, '/login', 'POST', { ...SIN, cuerpo: BUENA, cabeceras: { 'Content-Type': 'application/json' } });
  assert.equal(tipo.estado, 400);
});

test('un cuerpo sin Content-Length que crece sin parar se corta con 413', async () => {
  const respuesta = await new Promise((resolver, rechazar) => {
    const trozos = [];
    const s = connect({ port: t.puerto, host: '127.0.0.1' }, () => {
      s.write('POST /login HTTP/1.1\r\nHost: x\r\nOrigin: http://x\r\nContent-Type: application/x-www-form-urlencoded\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n');
      for (let i = 0; i < 4; i += 1) s.write(`400\r\n${'a'.repeat(1024)}\r\n`);
    });
    s.on('data', (d) => trozos.push(d));
    s.on('error', () => {});
    s.on('close', () => resolver(Buffer.concat(trozos).toString()));
    s.setTimeout(5000, () => rechazar(new Error('espera')));
  });
  assert.match(respuesta, /^HTTP\/1\.1 413 /);
});

test('un cuerpo que no termina de llegar se corta por tiempo límite (408)', async () => {
  const s = await conServidor(ARCHIVOS, { tiempoCuerpoMs: 300, sinSesion: true });
  try {
    const respuesta = await new Promise((resolver, rechazar) => {
      const trozos = [];
      const c = connect({ port: s.puerto, host: '127.0.0.1' }, () => {
        c.write('POST /login HTTP/1.1\r\nHost: x\r\nOrigin: http://x\r\nContent-Type: application/x-www-form-urlencoded\r\nContent-Length: 50\r\nConnection: close\r\n\r\nusuario=');
      });
      c.on('data', (d) => trozos.push(d));
      c.on('error', () => {});
      c.on('close', () => resolver(Buffer.concat(trozos).toString()));
      c.setTimeout(5000, () => rechazar(new Error('espera')));
    });
    assert.match(respuesta, /^HTTP\/1\.1 408 /);
  } finally { await s.cerrar(); }
});

test('tras 10 fallos el 11.º da 429 con el formulario y el texto fijo, también con la clave buena, y sin scrypt', async () => {
  const s = await conServidor(ARCHIVOS, { limite: { maxFallos: LIMITE_FALLOS.maxFallos, ventanaMs: 60 * 1000 }, sinSesion: true });
  try {
    for (let i = 0; i < LIMITE_FALLOS.maxFallos; i += 1) assert.equal((await pedir(s.puerto, '/login', 'POST', { ...SIN, cuerpo: MALA })).estado, 401);
    const inicio = process.hrtime.bigint();
    const r = await pedir(s.puerto, '/login', 'POST', { ...SIN, cuerpo: MALA });
    const buena = await entrar(s.puerto);
    const ms = Number(process.hrtime.bigint() - inicio) / 1e6;
    for (const x of [r, buena]) {
      assert.equal(x.estado, 429);
      assert.ok(x.cuerpo.includes('<form method="post" action="/login">'));
      assert.ok(x.cuerpo.includes('Demasiados intentos'));
      assert.equal(x.encabezados['set-cookie'], undefined);
    }
    assert.ok(ms < 1000, `sin scrypt: ${ms} ms`);
  } finally { await s.cerrar(); }
});

test('una sesión vencida (reloj inyectado) da 401 exactamente a las 12 h', async () => {
  const reloj = { t: 5000 };
  const s = await conServidor(ARCHIVOS, { reloj: () => reloj.t });
  try {
    reloj.t += SESION.vigenciaMs - 1;
    assert.equal((await pedir(s.puerto, '/foto.json')).estado, 200);
    reloj.t += 1;
    assert.equal((await pedir(s.puerto, '/foto.json')).estado, 401);
    assert.equal((await pedir(s.puerto, '/', 'GET', { cabeceras: HTML })).estado, 303, 'la navegación vuelve al formulario');
  } finally { await s.cerrar(); }
});

test('el reloj por omisión de las sesiones es el de pared: con el de pared +12 h y el monótono quieto, la sesión vence', async () => {
  const hora = mock.method(performance, 'now', () => 1000);
  const pared = mock.method(Date, 'now', () => PARED_INICIAL);
  const s = await conServidor(ARCHIVOS);
  try {
    assert.equal((await pedir(s.puerto, '/foto.json')).estado, 200);
    pared.mock.mockImplementation(() => PARED_INICIAL + SESION.vigenciaMs - 1);
    assert.equal((await pedir(s.puerto, '/foto.json')).estado, 200);
    pared.mock.mockImplementation(() => PARED_INICIAL + SESION.vigenciaMs);
    assert.equal((await pedir(s.puerto, '/foto.json')).estado, 401, 'el Mac suspendido no alarga la sesión');
  } finally { hora.mock.restore(); pared.mock.restore(); await s.cerrar(); }
});

test('el vencimiento es absoluto: usar la sesión no lo renueva', async () => {
  const reloj = { t: 0 };
  const s = await conServidor(ARCHIVOS, { reloj: () => reloj.t });
  try {
    for (let i = 0; i < 4; i += 1) { reloj.t += SESION.vigenciaMs / 4 - 1; assert.equal((await pedir(s.puerto, '/foto.json')).estado, 200); }
    reloj.t += 4;
    assert.equal((await pedir(s.puerto, '/foto.json')).estado, 401);
  } finally { await s.cerrar(); }
});

test('tope de 20 sesiones: la 21.ª descarta la más vieja', async () => {
  const s = await conServidor(ARCHIVOS, { sinSesion: true, limite: { maxFallos: 1000, ventanaMs: 60 * 1000 } });
  try {
    const cookies = [];
    for (let i = 0; i < SESION.tope + 1; i += 1) cookies.push(cookieDe(await entrar(s.puerto)));
    assert.equal((await pedir(s.puerto, '/foto.json', 'GET', { cookie: cookies[0] })).estado, 401);
    for (const c of cookies.slice(1)) assert.equal((await pedir(s.puerto, '/foto.json', 'GET', { cookie: c })).estado, 200);
    assert.equal(SESION.tope, 20);
  } finally { await s.cerrar(); }
});

test('no-store y Vary: Cookie en todas las rutas y estados, con los encabezados de seguridad', async () => {
  const gran = `usuario=a&clave=${'x'.repeat(3 * 1024)}`;
  const tabla = [
    ['303 navegación', '/', 'GET', { ...SIN, cabeceras: HTML }, 303],
    ['401 foto', '/foto.json', 'GET', SIN, 401],
    ['401 HEAD', '/', 'HEAD', SIN, 401],
    ['200 formulario', '/login', 'GET', SIN, 200],
    ['401 login malo', '/login', 'POST', { ...SIN, cuerpo: MALA }, 401],
    ['303 login bueno', '/login', 'POST', { ...SIN, cuerpo: BUENA }, 303],
    ['403 login origen', '/login', 'POST', { ...SIN, cuerpo: BUENA, origen: 'http://otro.example' }, 403],
    ['413 login', '/login', 'POST', { ...SIN, cuerpo: gran }, 413],
    ['303 logout', '/logout', 'POST', SIN, 303],
    ['403 logout', '/logout', 'POST', { origen: 'http://otro.example' }, 403],
    ['200 página', '/', 'GET', {}, 200],
    ['200 mjs', '/app/a.mjs', 'GET', {}, 200],
    ['200 css', '/estilos/c.css', 'GET', {}, 200],
    ['200 foto', '/foto.json', 'GET', {}, 200],
    ['404', '/nada.html', 'GET', {}, 404],
    ['405', '/', 'PUT', {}, 405],
  ];
  const bloqueado = await conServidor(ARCHIVOS, { sinSesion: true, limite: { maxFallos: 1, ventanaMs: 60 * 1000 }, tiempoCuerpoMs: 300 });
  try {
    await pedir(bloqueado.puerto, '/login', 'POST', { ...SIN, cuerpo: MALA });
    const extra = [
      ['429 login', bloqueado.puerto, '/login', 'POST', { ...SIN, cuerpo: BUENA }, 429],
      ['408 cuerpo lento', bloqueado.puerto, '/login', 'POST', { ...SIN, cuerpo: 'usuario=', cabeceras: { 'Content-Length': '50' } }, 408],
    ];
    for (const [nombre, puerto, ruta, metodo, opciones, estado] of extra) await comprobar(nombre, puerto, ruta, metodo, opciones, estado);
  } finally { await bloqueado.cerrar(); }
  await comprobar('400 Content-Type ajeno', t.puerto, '/login', 'POST', { ...SIN, cuerpo: BUENA, cabeceras: { 'Content-Type': 'application/json' } }, 400);
  for (const [nombre, texto, estado] of [
    ['431 encabezados grandes', `GET / HTTP/1.1\r\nHost: x\r\nX-Relleno: ${'a'.repeat(20 * 1024)}\r\n\r\n`, 431],
    ['400 errorDeSocket', 'BASURA\r\n\r\n', 400],
  ]) revisar(nombre, await pedirCrudo(t.puerto, texto), estado);
  for (const [nombre, ruta, metodo, opciones, estado] of tabla) await comprobar(nombre, t.puerto, ruta, metodo, opciones, estado);
  await iniciarSesion(t.puerto);
});

function revisar(nombre, r, estado) {
  assert.equal(r.estado, estado, nombre);
  assert.equal(r.encabezados['cache-control'], 'no-store', nombre);
  assert.equal(r.encabezados.vary, 'Cookie', nombre);
  for (const n of NOMBRES_ESPERADOS) assert.ok(r.encabezados[n], `${nombre} ${n}`);
}

const comprobar = async (nombre, puerto, ruta, metodo, opciones, estado) => revisar(nombre, await pedir(puerto, ruta, metodo, opciones), estado);

test('el formulario trae su propia CSP y el resto de la página la de _headers', async () => {
  const f = await pedir(t.puerto, '/login', 'GET', SIN);
  assert.notEqual(f.encabezados['content-security-policy'], encabezadosEsperados()['content-security-policy']);
  assert.match(f.encabezados['content-security-policy'], /^default-src 'none'; style-src 'sha256-[A-Za-z0-9+/=]+'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'$/);
  assert.equal((await pedir(t.puerto, '/')).encabezados['content-security-policy'], encabezadosEsperados()['content-security-policy']);
});
