// Monitor 5 · la consulta de salud de 008 (primera salida a la red del recolector). TODO con dependencias inyectadas: un `pedir`
// falso, una peticion falsa y un resolutor falso; ningun paquete sale a la red. Hosts `.example`, versiones inventadas.
import test from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';
import { EventEmitter } from 'node:events';
import {
  analizarUrlSalud, esDireccionPublica, crearLookup, pedirHttps, leerSalud008, crearSalud008,
  SALUD_008_TOPE_MS, SALUD_008_MAX_BYTES, SALUD_008_CACHE_MS, AVISO_SALUD_008,
} from '../../recolector/salud-008.mjs';
import { SEGUNDO_MS, LATIDO_FOTO_MS, TOLERANCIA_LATIDO_MS } from '../../recolector/constantes.mjs';

const HOST = 'salud.host-inventado.example';
const URL_BUENA = `https://${HOST}/api/estado-inventado`;
const SHA = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
const CORTA = SHA.slice(0, 12);
const AHORA = Date.parse('2026-12-28T15:00:00Z');
const json = (o) => Buffer.from(JSON.stringify(o), 'utf8');
const respuesta = (cuerpo, extra = {}) => ({ status: 200, tipo: 'application/json; charset=utf-8', cuerpo, ...extra });
const pedirCon = (r) => async () => r;

// ---------------- la URL ----------------

test('url: acepta https, nombre de host con 2 o mas etiquetas, puerto 443 o ausente, ruta simple', () => {
  assert.deepEqual({ ...analizarUrlSalud(URL_BUENA) }, { host: HOST, ruta: '/api/estado-inventado' });
  assert.deepEqual({ ...analizarUrlSalud(`https://${HOST}:443/api/x`) }, { host: HOST, ruta: '/api/x' });
  assert.deepEqual({ ...analizarUrlSalud(`https://${HOST}`) }, { host: HOST, ruta: '/' });
});

const URLS_MALAS = [
  ['http', `http://${HOST}/api`],
  ['otro esquema', `ftp://${HOST}/api`],
  ['otro puerto', `https://${HOST}:8443/api`],
  ['puerto 80', `https://${HOST}:80/api`],
  ['IP v4 literal', 'https://203.0.113.9/api'],
  ['IP v4 decimal', 'https://2130706433/api'],
  ['IP v4 hexadecimal', 'https://0x7f.1/api'],
  ['IP v6 literal', 'https://[2001:db8::1]/api'],
  ['loopback por nombre de una etiqueta', 'https://localhost/api'],
  ['usuario y clave', `https://usuario:clave@${HOST}/api`],
  ['solo usuario', `https://usuario@${HOST}/api`],
  ['arroba suelta', `https://${HOST}@otro.example/api`],
  ['query', `https://${HOST}/api?a=1`],
  ['query vacia', `https://${HOST}/api?`],
  ['fragmento', `https://${HOST}/api#x`],
  ['fragmento vacio', `https://${HOST}/api#`],
  ['espacio', `https://${HOST}/api x`],
  ['salto de linea', `https://${HOST}/api\r\nX: 1`],
  ['barra invertida', `https://${HOST}\\@otro.example/api`],
  ['porcentaje', `https://${HOST}/%2e%2e/api`],
  ['host no ASCII', 'https://exámple.example/api'],
  ['host con punto final', `https://${HOST}./api`],
  ['etiqueta vacia', 'https://a..example/api'],
  ['guion bajo', 'https://a_b.example/api'],
  ['sin host', 'https:///api'],
  ['vacia', ''],
  ['solo el esquema', 'https://'],
  ['demasiado larga', `https://${HOST}/${'a'.repeat(600)}`],
  ['numero', 12],
  ['nulo', null],
  ['indefinido', undefined],
  ['objeto', { href: URL_BUENA }],
  ['arreglo', [URL_BUENA]],
];

for (const [nombre, valor] of URLS_MALAS) {
  test(`url: se rechaza ${nombre}`, () => {
    assert.equal(analizarUrlSalud(valor), null);
  });
}

// ---------------- las direcciones ----------------

const V4_NO_PUBLICAS = [
  '0.0.0.0', '0.255.255.255', '10.1.2.3', '100.64.0.1', '100.127.255.255', '127.0.0.1', '127.255.255.254', '169.254.169.254', '172.16.0.1',
  '172.31.255.255', '192.0.0.1', '192.0.2.1', '192.88.99.1', '192.168.1.1', '198.18.0.1', '198.19.255.255', '198.51.100.7', '203.0.113.9',
  '224.0.0.1', '239.255.255.255', '240.0.0.1', '255.255.255.255',
];
const V4_PUBLICAS = ['9.9.9.9', '100.63.255.255', '100.128.0.0', '172.15.255.255', '172.32.0.0', '169.253.255.255', '169.255.0.0', '198.17.255.255', '198.20.0.0', '11.0.0.1', '126.255.255.255', '128.0.0.1', '223.255.255.255'];
const V6_NO_PUBLICAS = [
  '::', '::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:9.9.9.9', '::9.9.9.9', '64:ff9b::909:909', 'fc00::1', 'fd12:3456::1', 'fe80::1', 'fec0::1', 'ff02::1',
  '2001::1', '2001:db8::1', '2002:7f00:1::1', '100::1', '3fff::1', '2001:1::1', '1::1', '4000::1', '2001:0000:0:0:0:0:0:1',
];
const V6_PUBLICAS = ['2620:fe::fe', '2001:200::1', '2001:4860:4860::8888', '2a00:1450::1', '2606:4700:4700::1111', '3ffe::1'];
const NO_ES_IP = ['', 'host.example', '1.2.3', '9.9.9', '09.9.9.9', '9.9.9.9.9', '256.1.1.1', '9.9.9.9 ', ' 9.9.9.9', '2620:fe::fe%eth0', '2620:fe::fe::1', 'zzzz::1', null, undefined, 909, ['9.9.9.9']];

test('direccion publica: lo privado, loopback, link-local, CGNAT, documentacion, multicast y reservado de IPv4 NO es publico', () => {
  for (const ip of V4_NO_PUBLICAS) assert.equal(esDireccionPublica(ip), false, ip);
});

test('direccion publica: los bordes justo fuera de cada bloque reservado de IPv4 SI son publicos', () => {
  for (const ip of V4_PUBLICAS) assert.equal(esDireccionPublica(ip), true, ip);
});

test('direccion publica: IPv6 solo es publico dentro de 2000::/3 y sin los bloques de documentacion, Teredo, 6to4; mapeada y NAT64 no', () => {
  for (const ip of V6_NO_PUBLICAS) assert.equal(esDireccionPublica(ip), false, ip);
  for (const ip of V6_PUBLICAS) assert.equal(esDireccionPublica(ip), true, ip);
});

test('direccion publica: lo que no es una IP bien formada nunca es publico', () => {
  for (const x of NO_ES_IP) assert.equal(esDireccionPublica(x), false, String(x));
});

// ---------------- el lookup propio ----------------

const unLookup = (resolver) => (host, opciones) => new Promise((res) => {
  crearLookup(resolver)(host, opciones, (...args) => res(args));
});

test('lookup: resuelve UNA vez, revisa todas las direcciones y entrega la ya revisada (una sola, o la lista con all)', async () => {
  const llamadas = [];
  const resolver = async (host) => { llamadas.push(host); return [{ address: '9.9.9.9', family: 4 }, { address: '2620:fe::fe', family: 6 }]; };
  assert.deepEqual(await unLookup(resolver)(HOST, {}), [null, '9.9.9.9', 4]);
  assert.deepEqual(await unLookup(resolver)(HOST, { all: true }), [null, [{ address: '9.9.9.9', family: 4 }, { address: '2620:fe::fe', family: 6 }]]);
  assert.deepEqual(llamadas, [HOST, HOST], 'una resolucion por llamada, nunca mas');
});

test('lookup: si CUALQUIER direccion no es publica, falla y no entrega ninguna (tambien con all)', async () => {
  const mezcla = async () => [{ address: '9.9.9.9', family: 4 }, { address: '10.0.0.8', family: 4 }];
  for (const opciones of [{}, { all: true }]) {
    const [err, ...resto] = await unLookup(mezcla)(HOST, opciones);
    assert.ok(err instanceof Error);
    assert.equal(err.code, 'ERR_SALUD_DIRECCION');
    assert.deepEqual(resto, []);
    assert.equal(err.message.includes('10.0.0.8') || err.message.includes(HOST), false, 'el error no repite ni la direccion ni el host');
  }
});

test('lookup: un resolutor que lanza, da una forma rara, una lista vacia o larga, o una familia que no cuadra, es un error y nada mas', async () => {
  const malos = [
    async () => { throw new Error('boom 9.9.9.9'); },
    async () => null, async () => [], async () => 'x', async () => [null],
    async () => [{ address: '9.9.9.9', family: 6 }],
    async () => [{ address: '2620:fe::fe', family: 4 }],
    async () => [{ address: 9, family: 4 }],
    async () => Array.from({ length: 17 }, () => ({ address: '9.9.9.9', family: 4 })),
    () => { throw new Error('sincrono'); },
  ];
  for (const resolver of malos) {
    const [err, ...resto] = await unLookup(resolver)(HOST, { all: true });
    assert.equal(err?.code, 'ERR_SALUD_DIRECCION');
    assert.deepEqual(resto, []);
    assert.equal(err.message.includes('9.9.9.9') || err.message.includes('boom'), false);
  }
});

test('lookup: acepta la forma (host, callback) sin opciones', async () => {
  const resultado = await new Promise((res) => { crearLookup(async () => [{ address: '9.9.9.9', family: 4 }])(HOST, (...a) => res(a)); });
  assert.deepEqual(resultado, [null, '9.9.9.9', 4]);
});

// ---------------- la peticion HTTPS (con `request` falso) ----------------

/** Una peticion falsa: devuelve lo que se le diga y deja a la vista las opciones con las que se la pidio. */
function peticionFalsa({ status = 200, headers = { 'content-type': 'application/json' }, trozos = [json({ version: SHA })], cierraSinFin = false, errorDePeticion = false } = {}) {
  const visto = { opciones: null, resDestruida: false, reqDestruida: false, leidos: 0, fin: false };
  const request = (opciones, alResponder) => {
    visto.opciones = opciones;
    const req = new EventEmitter();
    req.destroy = () => { visto.reqDestruida = true; };
    req.end = () => setImmediate(() => {
      if (errorDePeticion) { req.emit('error', Object.assign(new Error(`fallo con ${opciones.host}`), { code: 'ECONNREFUSED' })); return; }
      const res = new EventEmitter();
      Object.assign(res, { statusCode: status, headers });
      res.destroy = () => { visto.resDestruida = true; };
      alResponder(res);
      for (const t of trozos) {
        if (visto.resDestruida) return;
        visto.leidos += 1;
        res.emit('data', t);
      }
      if (cierraSinFin) { res.emit('close'); return; }
      visto.fin = true;
      res.emit('end');
    });
    return req;
  };
  return { request, visto };
}
const resolverPublico = async () => [{ address: '9.9.9.9', family: 4 }];
const pedirReal = (falsa, extra = {}) => pedirHttps({ host: HOST, ruta: '/api/x', maxBytes: SALUD_008_MAX_BYTES, signal: new AbortController().signal, resolver: resolverPublico, request: falsa.request, ...extra });

test('pedirHttps: GET con Agent propio, TLS verificado, lookup propio, solo cabeceras fijas y sin cookies, autorizacion, proxy ni auth', async () => {
  const falsa = peticionFalsa();
  const r = await pedirReal(falsa);
  const o = falsa.visto.opciones;
  assert.equal(o.method, 'GET');
  assert.equal(o.host, HOST);
  assert.equal(o.port, 443);
  assert.equal(o.path, '/api/x');
  assert.deepEqual(Object.keys(o.headers).sort(), ['accept', 'accept-encoding']);
  assert.equal(o.headers['accept-encoding'], 'identity');
  for (const prohibida of ['auth', 'socketPath', 'proxy', 'localAddress', 'family', 'insecureHTTPParser', 'rejectUnauthorized', 'checkServerIdentity']) {
    assert.equal(Object.hasOwn(o, prohibida), false, `la peticion no fija ${prohibida}: va en el Agent`);
  }
  assert.ok(o.agent instanceof https.Agent);
  assert.notEqual(o.agent, https.globalAgent);
  assert.equal(o.agent.options.rejectUnauthorized, true);
  assert.equal(o.agent.options.minVersion, 'TLSv1.2');
  assert.equal(typeof o.agent.options.lookup, 'function');
  assert.ok(Array.isArray(o.agent.options.ca) && o.agent.options.ca.length > 0, 'solo las raices incluidas en Node, no las del entorno');
  assert.equal(o.agent.options.keepAlive, false);
  assert.equal(r.status, 200);
  assert.equal(r.tipo, 'application/json');
  assert.deepEqual(JSON.parse(r.cuerpo.toString('utf8')), { version: SHA });
});

test('pedirHttps: cada llamada usa su propio Agent', async () => {
  const a = peticionFalsa(); const b = peticionFalsa();
  await pedirReal(a); await pedirReal(b);
  assert.notEqual(a.visto.opciones.agent, b.visto.opciones.agent);
});

test('pedirHttps: una redireccion (3xx) o cualquier otro estado no se sigue ni se lee: se devuelve el estado y se corta', async () => {
  for (const status of [301, 302, 307, 308, 404, 500]) {
    const falsa = peticionFalsa({ status, headers: { location: `https://otro.${HOST}/` }, trozos: [Buffer.from('x')] });
    const r = await pedirReal(falsa);
    assert.equal(r.status, status);
    assert.equal(r.cuerpo.length, 0);
    assert.equal(falsa.visto.resDestruida, true);
    assert.equal(falsa.visto.leidos, 0, 'no se leyo el cuerpo');
  }
});

test('pedirHttps: el tope de bytes se cuenta al recibir: pasa del tope, se corta y se falla sin leer el resto', async () => {
  const trozo = Buffer.alloc(1024 - 1, 0x61);
  const trozos = Array.from({ length: 8 }, () => trozo);
  const falsa = peticionFalsa({ trozos });
  await assert.rejects(pedirReal(falsa), /SALUD/);
  assert.equal(falsa.visto.resDestruida, true);
  assert.ok(falsa.visto.leidos <= Math.ceil(SALUD_008_MAX_BYTES / trozo.length) + 1, 'dejo de leer al pasar el tope');
  assert.equal(falsa.visto.fin, false);
});

test('pedirHttps: justo el tope pasa; un byte mas no', async () => {
  const justo = await pedirReal(peticionFalsa({ trozos: [Buffer.alloc(SALUD_008_MAX_BYTES, 0x20)] }));
  assert.equal(justo.cuerpo.length, SALUD_008_MAX_BYTES);
  await assert.rejects(pedirReal(peticionFalsa({ trozos: [Buffer.alloc(SALUD_008_MAX_BYTES + 1, 0x20)] })), /SALUD/);
});

test('pedirHttps: un Content-Length que ya pasa del tope se rechaza antes de leer nada', async () => {
  const falsa = peticionFalsa({ headers: { 'content-type': 'application/json', 'content-length': String(SALUD_008_MAX_BYTES + 1) } });
  await assert.rejects(pedirReal(falsa), /SALUD/);
  assert.equal(falsa.visto.leidos, 0);
  assert.equal(falsa.visto.resDestruida, true);
});

test('pedirHttps: una codificacion distinta de identity (gzip, br) se rechaza', async () => {
  for (const codificacion of ['gzip', 'br', 'deflate']) {
    await assert.rejects(pedirReal(peticionFalsa({ headers: { 'content-type': 'application/json', 'content-encoding': codificacion } })), /SALUD/, codificacion);
  }
  const r = await pedirReal(peticionFalsa({ headers: { 'content-type': 'application/json', 'content-encoding': 'identity' } }));
  assert.equal(r.status, 200);
});

test('pedirHttps: un cierre antes del fin, o un error de la peticion, es un rechazo con un texto fijo (sin host ni direccion)', async () => {
  const cortado = await pedirReal(peticionFalsa({ cierraSinFin: true })).catch((e) => e);
  assert.match(cortado.message, /^SALUD_/);
  const error = await pedirReal(peticionFalsa({ errorDePeticion: true })).catch((e) => e);
  assert.match(error.message, /^SALUD_/);
  assert.equal(error.message.includes(HOST), false);
  assert.equal(Object.hasOwn(error, 'cause'), false);
});

test('pedirHttps: si la senal se aborta, la peticion se destruye y se rechaza', async () => {
  const control = new AbortController();
  const falsa = peticionFalsa({ trozos: [] });
  const request = (o, cb) => {
    const req = falsa.request(o, () => {});
    const end = req.end; req.end = () => { /* nunca responde */ void end; };
    return req;
  };
  const promesa = pedirHttps({ host: HOST, ruta: '/', maxBytes: SALUD_008_MAX_BYTES, signal: control.signal, resolver: resolverPublico, request });
  control.abort();
  await assert.rejects(promesa, /SALUD/);
  assert.equal(falsa.visto.reqDestruida, true);
});

test('pedirHttps: con la pila real de Node el lookup propio rechaza una IP privada ANTES de conectar (el resolutor se llama una vez)', async () => {
  const llamadas = [];
  const resolver = async (host) => { llamadas.push(host); return [{ address: '127.0.0.1', family: 4 }]; };
  await assert.rejects(pedirHttps({ host: HOST, ruta: '/', maxBytes: SALUD_008_MAX_BYTES, signal: new AbortController().signal, resolver }), /SALUD/);
  assert.deepEqual(llamadas, [HOST]);
});

// ---------------- leerSalud008 ----------------

test('constantes: tope de tiempo total, tope de bytes y cache salen de unidades con nombre', () => {
  assert.equal(SALUD_008_TOPE_MS, 3 * SEGUNDO_MS);
  assert.equal(SALUD_008_MAX_BYTES, 4 * 1024);
  assert.equal(SALUD_008_CACHE_MS, LATIDO_FOTO_MS);
  assert.equal(AVISO_SALUD_008, 'aviso: salud 008 no disponible');
});

test('leerSalud008: una version de 40 hex sale cortada a 12 y NADA mas', async () => {
  const llamadas = [];
  const r = await leerSalud008({ url: URL_BUENA, pedir: async (a) => { llamadas.push(a); return respuesta(json({ version: SHA, estado: 'ok', secreto: 'valor-secreto', ruta: '/x/y', host: 'maquina' })); }, resolver: resolverPublico });
  assert.deepEqual({ ok: r.ok, valor: { ...r.valor } }, { ok: true, valor: { version: CORTA } });
  assert.deepEqual(Object.keys(r.valor), ['version']);
  assert.equal(JSON.stringify(r).includes('secreto'), false);
  assert.equal(llamadas.length, 1);
  assert.equal(llamadas[0].host, HOST);
  assert.equal(llamadas[0].ruta, '/api/estado-inventado');
  assert.equal(llamadas[0].maxBytes, SALUD_008_MAX_BYTES);
  assert.equal(llamadas[0].resolver, resolverPublico);
  assert.ok(llamadas[0].signal instanceof AbortSignal);
  assert.equal(Object.isFrozen(r), true);
});

test('leerSalud008: 503 (la ruta lo da cuando el estado no es ok) tambien se lee; 200 con tipo JSON con o sin charset', async () => {
  for (const [status, tipo] of [[503, 'application/json'], [200, 'application/json'], [200, 'application/json; charset=utf-8'], [200, 'Application/JSON;charset=UTF-8']]) {
    const r = await leerSalud008({ url: URL_BUENA, pedir: pedirCon(respuesta(json({ version: SHA }), { status, tipo })), resolver: resolverPublico });
    assert.equal(r.ok, true, `${status} ${tipo}`);
  }
});

test('leerSalud008: todo 3xx y cualquier otro estado (204, 400, 404, 500, 502) es falla, con version valida o no', async () => {
  for (const status of [204, 301, 302, 303, 307, 308, 400, 401, 404, 500, 502, 504, 199, 0, '200', null]) {
    const r = await leerSalud008({ url: URL_BUENA, pedir: pedirCon(respuesta(json({ version: SHA }), { status })), resolver: resolverPublico });
    assert.equal(r.ok, false, String(status));
  }
});

test('leerSalud008: un tipo que no es JSON (html, texto, json5, vacio, ausente) es falla', async () => {
  for (const tipo of ['text/html', 'text/plain', 'application/json5', 'application/jsonx', 'application/problem+json', 'application/json; charset=latin1', '', undefined, null, 5, 'application/json, text/html']) {
    const r = await leerSalud008({ url: URL_BUENA, pedir: pedirCon(respuesta(json({ version: SHA }), { tipo })), resolver: resolverPublico });
    assert.equal(r.ok, false, String(tipo));
  }
});

test('leerSalud008: «local» y cualquier otra forma de version es sin dato (falla), nunca un valor', async () => {
  const malas = [
    'local', '', SHA.toUpperCase(), SHA.slice(1), `${SHA}0`, ` ${SHA}`, `${SHA}\n`, `0x${SHA.slice(2)}`, `g${SHA.slice(1)}`, CORTA, 'a'.repeat(39), 7, null, true, [SHA], { v: SHA }, undefined,
  ];
  for (const version of malas) {
    const r = await leerSalud008({ url: URL_BUENA, pedir: pedirCon(respuesta(json({ version }))), resolver: resolverPublico });
    assert.equal(r.ok, false, JSON.stringify(version));
    assert.equal(Object.hasOwn(r, 'valor'), false);
  }
  const sin = await leerSalud008({ url: URL_BUENA, pedir: pedirCon(respuesta(json({ otro: SHA }))), resolver: resolverPublico });
  assert.equal(sin.ok, false);
});

test('leerSalud008: JSON roto, que no es objeto, bytes no UTF-8, o un cuerpo de mas del tope, es falla', async () => {
  const cuerpos = [
    Buffer.from('{"version":'), Buffer.from('no es json'), Buffer.alloc(0), json([SHA]), json(SHA), json(null), json(7),
    Buffer.concat([Buffer.from('{"version":"'), Buffer.from([0xff, 0xfe]), Buffer.from('"}')]),
    Buffer.from(`${JSON.stringify({ version: SHA })}${' '.repeat(SALUD_008_MAX_BYTES)}`), // valido, pero de mas del tope
    'cadena en vez de Buffer', null, undefined,
  ];
  for (const cuerpo of cuerpos) {
    const r = await leerSalud008({ url: URL_BUENA, pedir: pedirCon(respuesta(cuerpo)), resolver: resolverPublico });
    assert.equal(r.ok, false);
  }
});

test('leerSalud008: un pedir que rechaza, lanza, o da otra forma es falla y nunca una excepcion', async () => {
  const pedires = [
    async () => { throw new Error(`fallo en ${HOST}`); },
    () => { throw new Error('sincrono'); },
    () => Promise.reject(null),
    pedirCon(null), pedirCon(undefined), pedirCon('texto'), pedirCon(7), pedirCon([]),
  ];
  for (const pedir of pedires) {
    const r = await leerSalud008({ url: URL_BUENA, pedir, resolver: resolverPublico });
    assert.equal(r.ok, false);
    assert.equal(JSON.stringify(r).includes(HOST), false, 'la falla no lleva texto de la excepcion');
  }
});

test('leerSalud008: con una URL invalida no se llama a pedir y es falla', async () => {
  let llamado = 0;
  for (const [, url] of URLS_MALAS) {
    const r = await leerSalud008({ url, pedir: async () => { llamado += 1; return respuesta(json({ version: SHA })); }, resolver: resolverPublico });
    assert.equal(r.ok, false);
  }
  assert.equal(llamado, 0);
});

test('leerSalud008: el tope de tiempo es TOTAL: un pedir que nunca responde vence, la senal se aborta y la falla es limpia', async () => {
  let senal = null;
  const t0 = Date.now();
  const r = await leerSalud008({ url: URL_BUENA, pedir: ({ signal }) => { senal = signal; return new Promise(() => {}); }, resolver: resolverPublico, topeMs: 37 });
  assert.equal(r.ok, false);
  assert.equal(senal.aborted, true);
  assert.ok(Date.now() - t0 < SEGUNDO_MS, 'vencio por su tope y no esperando');
});

test('leerSalud008: si pedir responde a tiempo, el temporizador se limpia (no queda ninguno vivo ni se aborta la senal)', async () => {
  let senal = null;
  const r = await leerSalud008({ url: URL_BUENA, pedir: async ({ signal }) => { senal = signal; return respuesta(json({ version: SHA })); }, resolver: resolverPublico, topeMs: 37 });
  assert.equal(r.ok, true);
  await new Promise((res) => setTimeout(res, 80));
  assert.equal(senal.aborted, false, 'el tope no vence despues de terminar');
});

// ---------------- la cache y el aviso ----------------

function conSalud({ respuestas }) {
  const avisos = [];
  const llamadas = [];
  const pedir = async (a) => { llamadas.push(a); const r = respuestas[Math.min(llamadas.length, respuestas.length) - 1]; if (r instanceof Error) throw r; return r; };
  const salud = crearSalud008({ url: URL_BUENA, pedir, resolver: resolverPublico, registrar: (l) => avisos.push(l) });
  return { salud, avisos, llamadas };
}

test('cache: dentro de un latido se responde sin volver a pedir; pasado el latido (menos la tolerancia del latido) se vuelve a pedir', async () => {
  const { salud, llamadas } = conSalud({ respuestas: [respuesta(json({ version: SHA })), respuesta(json({ version: 'b'.repeat(40) }))] });
  const a = await salud.leer(AHORA);
  const b = await salud.leer(AHORA + SALUD_008_CACHE_MS - TOLERANCIA_LATIDO_MS - 1);
  assert.equal(llamadas.length, 1);
  assert.equal(b, a);
  const c = await salud.leer(AHORA + SALUD_008_CACHE_MS - TOLERANCIA_LATIDO_MS);
  assert.equal(llamadas.length, 2);
  assert.equal(c.valor.version, 'b'.repeat(12));
});

test('cache: tambien las FALLAS se cachean, para no golpear la ruta; y el aviso fijo sale una vez por consulta, sin URL ni valor', async () => {
  const { salud, llamadas, avisos } = conSalud({ respuestas: [new Error(`caida de ${HOST}`)] });
  assert.equal((await salud.leer(AHORA)).ok, false);
  assert.equal((await salud.leer(AHORA + SEGUNDO_MS)).ok, false);
  assert.equal(llamadas.length, 1);
  assert.deepEqual(avisos, ['aviso: salud 008 no disponible']);
  await salud.leer(AHORA + SALUD_008_CACHE_MS);
  assert.deepEqual(avisos, ['aviso: salud 008 no disponible', 'aviso: salud 008 no disponible'], 'a lo sumo una vez por minuto: una por consulta de cada minuto');
  assert.equal(JSON.stringify(avisos).includes('inventado'), false);
  assert.equal(JSON.stringify(avisos).includes(CORTA), false);
});

test('cache: una consulta buena no deja aviso; un «local» o una version rara deja el mismo aviso fijo', async () => {
  const buena = conSalud({ respuestas: [respuesta(json({ version: SHA }))] });
  await buena.salud.leer(AHORA);
  assert.deepEqual(buena.avisos, []);
  const local = conSalud({ respuestas: [respuesta(json({ version: 'local' }))] });
  await local.salud.leer(AHORA);
  assert.deepEqual(local.avisos, [AVISO_SALUD_008]);
});

test('cache: dos lecturas a la vez comparten la misma consulta; un reloj que retrocede no se queda con lo viejo', async () => {
  const { salud, llamadas } = conSalud({ respuestas: [respuesta(json({ version: SHA })), respuesta(json({ version: SHA }))] });
  await Promise.all([salud.leer(AHORA), salud.leer(AHORA)]);
  assert.equal(llamadas.length, 1);
  await salud.leer(AHORA - SALUD_008_CACHE_MS);
  assert.equal(llamadas.length, 2);
});

test('cache: sin registrar no lanza; la falla de registrar tampoco corta', async () => {
  const sin = crearSalud008({ url: URL_BUENA, pedir: async () => { throw new Error('x'); }, resolver: resolverPublico });
  assert.equal((await sin.leer(AHORA)).ok, false);
  const roto = crearSalud008({ url: URL_BUENA, pedir: async () => { throw new Error('x'); }, resolver: resolverPublico, registrar: () => { throw new Error('y'); } });
  assert.equal((await roto.leer(AHORA)).ok, false);
});
