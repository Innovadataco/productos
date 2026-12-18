// Nombres de rol con variantes (sin «de», sufijo « [ref]»), `de` de los recibidos y `para` por direccion
// (cerebro-nombres). Todo inventado: las direcciones y los ids no existen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizarRol, limpiarTexto } from '../../recolector/roles.mjs';
import { parsearAbiertos } from '../../recolector/bandeja.mjs';
import {
  estadoInicial, leerLinea, aplicarLineas, contenidoDe,
} from '../../recolector/sesiones-incremental.mjs';
import { eventosSesion } from '../../recolector/derivar.mjs';
import { armarFoto, serializar } from '../../recolector/foto.mjs';
import { validarFoto } from '../../sitio/esquema/validar.mjs';
import { entradaFicticia } from './apoyo/foto-ficticia.mjs';
import {
  asistente, texto, enviar, herramienta, entranteCon,
} from './apoyo/transcripcion.mjs';

const AHORA = Date.parse('2026-12-17T15:20:00Z');
const MIN = 60 * 1000;
const DIR_LIDER = 'uds:/tmp/cc-socks/12345.sock';
const DIR_OTRA = 'uds:/tmp/cc-socks/54321.sock';
const ROLES = new Map([['s-lider', 'lider'], ['s-fab', 'fabrica_cerebro'], ['s-dev', 'desarrollo_cerebro']]);
const contenido = (lineas, roles = ROLES) => contenidoDe(aplicarLineas(estadoInicial(), lineas, { ahoraMs: AHORA }), { roles, ahoraMs: AHORA });
// Los mensajes ya no llevan texto (privacidad): se hallan por su hora. `entrada` pone AHORA - 1 min y `envio` AHORA - 2 min.
const ENTRADA_MS = AHORA - MIN;
const ENVIO_MS = AHORA - 2 * MIN;
const por = (c, ms) => c.mensajes.find((m) => m.ms === ms);
const entrada = (cuerpo, atributos, id = 's-fab', ms = AHORA - MIN) => entranteCon(id, ms, cuerpo, atributos);
const envio = (to, cuerpo, id = 's-dev', ms = AHORA - 2 * MIN) => asistente(id, ms, [herramienta('SendMessage', { to, message: cuerpo })]);

// ---------- 1. «Lider Fabrica» (alias en la TABLA) ----------

test('nombres 1: "Líder Fabrica" (sin «de» ni tilde) es lider', () => {
  for (const v of ['Líder Fabrica', 'lider fabrica', 'LÍDER FÁBRICA', 'el Líder Fábrica (sesión nueva)']) assert.equal(normalizarRol(v), 'lider', v);
});

test('nombres 1 (guarda): los nombres con «de» y lo desconocido siguen igual', () => {
  assert.equal(normalizarRol('Líder de Fábrica'), 'lider');
  assert.equal(limpiarTexto('Líder de Fábrica'), 'lider de fabrica');
  for (const v of ['de fabrica', 'Lider', 'Fabrica', 'Lider Fabrica Extra']) assert.equal(normalizarRol(v), null, v);
});

test('nombres 1: la BANDEJA lee "Líder Fabrica" y conserva la clave de "Líder de Fábrica"', () => {
  const lineas = [
    '- [ ] **De Líder Fabrica para Fábrica PI · 13-12 10:00** a',
    '- [ ] **De Líder de Fábrica para Fábrica PI · 13-12 10:00** b',
  ].join('\n');
  const [a, b] = parsearAbiertos(lineas);
  assert.equal(a.de, 'lider');
  assert.equal(b.de, 'lider');
  assert.match(b.clave, /^lider de fabrica\|fabrica pi\|/);
});

// ---------- 2. sufijo « [ref]» ----------

test('nombres 2: un sufijo final " [ref]" de 1 a 12 alfanumericos se quita', () => {
  for (const v of ['Desarrollo Inv [abc123]', 'Desarrollo Inv [a]', 'Desarrollo Inv [ABCDEF123456]', 'desarrollo inv  [x9]']) {
    assert.equal(normalizarRol(v), 'desarrollo_inv', v);
  }
  assert.equal(limpiarTexto('Desarrollo Inv [abc123]'), 'desarrollo inv');
});

test('nombres 2 (negativos): solo se quita al final y con 1 a 12 alfanumericos', () => {
  assert.equal(normalizarRol('[abc123] Desarrollo Inv'), null);
  assert.equal(normalizarRol('Desarrollo Inv [x] extra'), null);
  assert.equal(normalizarRol('Nombre Desconocido [abc123]'), null);
  assert.equal(normalizarRol('Desarrollo Inv [abcdef1234567]'), null, '13 caracteres');
  assert.equal(normalizarRol('Desarrollo Inv []'), null, 'vacio');
  assert.equal(normalizarRol('Desarrollo Inv [a b]'), null, 'con espacio');
});

// ---------- 3. `de` de los recibidos ----------

test('nombres 3: leerLinea guarda de = lider para from-name "Líder Fabrica"', () => {
  const l = leerLinea(entrada('hola', { from: DIR_LIDER, 'from-session': 'local_inventado1', 'from-name': 'Líder Fabrica' }), AHORA);
  assert.equal(l.mensajes[0].de, 'lider');
});

test('nombres 3: el recibido sale con de = lider cuando el from-name es "Líder Fabrica"', () => {
  const c = contenido([entrada('recibido uno', { from: DIR_LIDER, 'from-session': 'local_inventado1', 'from-name': 'Líder Fabrica' })]);
  assert.equal(por(c, ENTRADA_MS).de, 'lider');
});

test('nombres 3: primero manda el rol de la sesion de origen (from-session) y luego el from-name', () => {
  const c = contenido([
    entrada('por sesion', { 'from-session': 's-dev', 'from-name': 'Líder de Fábrica' }),
    entrada('por nombre', { 'from-session': 'local_sin_rol', 'from-name': 'Líder Fabrica' }, 's-fab', AHORA - 3 * MIN),
  ]);
  assert.equal(por(c, ENTRADA_MS).de, 'desarrollo_cerebro', 'la sesion con rol gana al nombre');
  assert.equal(por(c, AHORA - 3 * MIN).de, 'lider');
});

test('nombres 3: una sesion de origen sin linea ROL toma el rol deducido de su carpeta', () => {
  const previo = aplicarLineas(estadoInicial(), [asistente('s-inv', AHORA - 5 * MIN, [texto('x')])], { ahoraMs: AHORA, carpeta: 'inv-008-productos' });
  const estado = aplicarLineas(previo, [entrada('deducido', { 'from-session': 's-inv', 'from-name': 'Nombre Raro' })], { ahoraMs: AHORA });
  const c = contenidoDe(estado, { roles: ROLES, ahoraMs: AHORA });
  assert.equal(por(c, ENTRADA_MS).de, 'desarrollo_inv');
});

test('nombres 3 (negativo): from-name desconocido y from-session sin rol da de = null, nunca el texto crudo', () => {
  const c = contenido([entrada('desconocido', { from: DIR_LIDER, 'from-session': 'local_sin_rol', 'from-name': 'Nombre Desconocido [zz9]' })]);
  const m = por(c, ENTRADA_MS);
  assert.equal(m.de, null);
  assert.equal(JSON.stringify(c.mensajes).includes('Desconocido'), false, 'el nombre crudo no llega al evento');
});

// ---------- 4. `para` como direccion ----------

test('nombres 4: leerLinea guarda deDireccion solo si la direccion cumple el formato exacto', () => {
  const dir = (d) => leerLinea(entrada('x', { from: d, 'from-name': 'Líder Fabrica' }), AHORA).mensajes[0].deDireccion;
  assert.equal(dir(DIR_LIDER), DIR_LIDER);
  assert.equal(dir('uds:/tmp/cc-socks/1234567.sock'), 'uds:/tmp/cc-socks/1234567.sock');
  for (const mala of ['uds:/etc/x.sock', 'uds:/tmp/cc-socks/../a.sock', 'uds:/tmp/cc-socks/12345678.sock', 'uds:/tmp/cc-socks/12a.sock', 'uds:/tmp/cc-socks/.sock', 'x uds:/tmp/cc-socks/1.sock', 'uds:/tmp/cc-socks/1.sock ']) {
    assert.equal(dir(mala), null, mala);
  }
  assert.equal(leerLinea(entrada('x', { 'from-name': 'Líder Fabrica' }), AHORA).mensajes[0].deDireccion, null, 'sin from=');
});

test('nombres 4: un envio a una direccion vista en un recibido de "Líder Fabrica" resuelve para = lider', () => {
  const c = contenido([
    entrada('recibido', { from: DIR_LIDER, 'from-session': 'local_inventado1', 'from-name': 'Líder Fabrica' }, 's-fab', AHORA - 5 * MIN),
    envio(DIR_LIDER, 'enviado a direccion'),
  ]);
  const m = por(c, ENVIO_MS);
  assert.equal(m.para, 'lider');
  assert.equal(m.para_nombre, 'Líder de Fábrica', 'el nombre sale del rol, no de la direccion');
});

test('nombres 4: tambien resuelve si la direccion se vio con un from-session cuyo rol es lider', () => {
  const c = contenido([
    entrada('recibido', { from: DIR_LIDER, 'from-session': 's-lider', 'from-name': 'Nombre Raro' }, 's-fab', AHORA - 5 * MIN),
    envio(DIR_LIDER, 'enviado por sesion'),
  ]);
  assert.equal(por(c, ENVIO_MS).para, 'lider');
});

test('nombres 4: la tabla tambien se arma con lo guardado en el estado de una corrida anterior', () => {
  const previo = aplicarLineas(estadoInicial(), [entrada('recibido', { from: DIR_LIDER, 'from-name': 'Líder Fabrica' }, 's-fab', AHORA - 9 * MIN)], { ahoraMs: AHORA });
  const estado = aplicarLineas(previo, [envio(DIR_LIDER, 'enviado luego')], { ahoraMs: AHORA });
  assert.equal(por(contenidoDe(estado, { roles: ROLES, ahoraMs: AHORA }), ENVIO_MS).para, 'lider');
});

test('nombres 4 (negativo): una direccion nunca vista da para = null y para_nombre sin la direccion', () => {
  const c = contenido([
    entrada('recibido', { from: DIR_LIDER, 'from-name': 'Líder Fabrica' }, 's-fab', AHORA - 5 * MIN),
    envio(DIR_OTRA, 'a otra direccion'),
  ]);
  const m = por(c, ENVIO_MS);
  assert.equal(m.para, null);
  assert.equal(JSON.stringify(m).includes('cc-socks'), false, 'ni para_nombre ni nada lleva la direccion cruda');
});

test('nombres 4 (negativo): la misma direccion vista con dos roles distintos da null', () => {
  const c = contenido([
    entrada('uno', { from: DIR_LIDER, 'from-name': 'Líder Fabrica' }, 's-fab', AHORA - 6 * MIN),
    entrada('dos', { from: DIR_LIDER, 'from-name': 'Fábrica PI' }, 's-fab', AHORA - 5 * MIN),
    envio(DIR_LIDER, 'ambigua'),
  ]);
  assert.equal(por(c, ENVIO_MS).para, null);
});

test('nombres 4 (negativo): una direccion con otro formato no entra en la tabla', () => {
  for (const mala of ['uds:/etc/x.sock', 'uds:/tmp/cc-socks/../a.sock', 'uds:/tmp/cc-socks/12345678.sock']) {
    const c = contenido([
      entrada('recibido', { from: mala, 'from-name': 'Líder Fabrica' }, 's-fab', AHORA - 5 * MIN),
      envio(mala, 'a formato malo'),
    ]);
    assert.equal(por(c, ENVIO_MS).para, null, mala);
  }
});

test('nombres 4 (guarda): un destinatario por nombre sigue resolviendo y su para_nombre no cambia', () => {
  const c = contenido([envio('Fábrica Cerebro', 'por nombre')]);
  const m = por(c, ENVIO_MS);
  assert.deepEqual([m.para, m.para_nombre], ['fabrica_cerebro', 'Fábrica Cerebro']);
});

test('nombres 4 (flujo): dos transcripciones inventadas, la foto sale con de y para resueltos y es valida', () => {
  // A (s-fab) envia a la direccion; B (s-rec) recibe un mensaje de la sesion de ese destino, con from, from-session y from-name.
  const lineas = [
    entrada('aviso de B', { from: DIR_LIDER, 'from-session': 'local_inventado2', 'from-name': 'Líder Fabrica' }, 's-rec', AHORA - 8 * MIN),
    envio(DIR_LIDER, 'informe de A', 's-fab', AHORA - 3 * MIN),
  ];
  const c = contenido(lineas);
  const eventos = eventosSesion({ mensajes: c.mensajes, acciones: {} });
  const recibido = eventos.find((e) => e.ms === AHORA - 8 * MIN);
  const enviado = eventos.find((e) => e.ms === AHORA - 3 * MIN);
  assert.equal(recibido.de, 'lider');
  assert.deepEqual([enviado.de, enviado.para], ['fabrica_cerebro', 'lider']);
  const base = entradaFicticia();
  const foto = armarFoto({ ...base, eventos: [...eventos, ...base.eventos].slice(0, 9) });
  const salida = serializar(foto).valor.toString('utf8');
  assert.equal(validarFoto(salida).ok, true);
  assert.equal(salida.includes('cc-socks'), false, 'la direccion no llega a la foto');
});

// ---------- 3b. from-name con otra forma (condicion 9) ----------

test('nombres 3: un from-name de mas de 120 caracteres da de = null y no llega a nombres ni a deNombre', () => {
  const largo = `Líder de Fábrica${' '.repeat(110)}x`;
  assert.ok(largo.length > 120);
  const linea = entrada('largo', { from: DIR_LIDER, 'from-session': 'local_inventado3', 'from-name': largo });
  const m = leerLinea(linea, AHORA).mensajes[0];
  assert.deepEqual([m.de, m.deNombre], [null, null]);
  const estado = aplicarLineas(estadoInicial(), [linea], { ahoraMs: AHORA });
  assert.deepEqual({ ...estado.nombres }, {});
});

test('nombres 3: un from-name con salto de linea da de = null y no llega a nombres ni a deNombre', () => {
  for (const nombre of ['Líder de Fábrica\n', 'Líder\nde Fábrica', 'Líder de Fábrica\r']) {
    const linea = entrada('con salto', { from: DIR_LIDER, 'from-session': 'local_inventado3', 'from-name': nombre });
    const m = leerLinea(linea, AHORA).mensajes[0];
    assert.deepEqual([m.de, m.deNombre], [null, null], JSON.stringify(nombre));
    assert.deepEqual({ ...aplicarLineas(estadoInicial(), [linea], { ahoraMs: AHORA }).nombres }, {}, JSON.stringify(nombre));
  }
});
