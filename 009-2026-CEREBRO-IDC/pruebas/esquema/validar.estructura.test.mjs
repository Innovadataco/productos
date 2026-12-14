// S4: foto válida, ESQUEMA, CAMPO (objetos completos y cerrados) y TIPO.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validarFoto } from '../../sitio/esquema/validar.mjs';
import { fotoTexto, fotoObjeto, conCambio } from './apoyo.mjs';

const rechaza = (texto, codigo, etiqueta = '') =>
  assert.deepEqual(validarFoto(texto), { ok: false, codigo }, etiqueta);

/** Rutas de todas las claves de la foto: [['cabecera','estado_general'], ['eventos',0,'hora'], ...]. */
function rutasDeClaves(valor, prefijo = []) {
  if (valor === null || typeof valor !== 'object') return [];
  return Object.entries(valor).flatMap(([k, v]) => {
    const ruta = [...prefijo, Array.isArray(valor) ? Number(k) : k];
    return Array.isArray(valor) ? rutasDeClaves(v, ruta) : [ruta, ...rutasDeClaves(v, ruta)];
  });
}
const padre = (foto, ruta) => ruta.slice(0, -1).reduce((o, k) => o[k], foto);
const congeladaProfunda = (v) =>
  v === null || typeof v !== 'object' || (Object.isFrozen(v) && Object.values(v).every(congeladaProfunda));

test('estructura: la foto ficticia pasa y foto es igual a JSON.parse', () => {
  const r = validarFoto(fotoTexto());
  assert.equal(r.ok, true);
  assert.deepEqual(r.foto, JSON.parse(fotoTexto()));
});

test('estructura: foto congelada en todos los niveles y nueva en cada llamada', () => {
  const a = validarFoto(fotoTexto());
  const b = validarFoto(fotoTexto());
  assert.ok(Object.isFrozen(a));
  assert.ok(congeladaProfunda(a.foto));
  assert.notEqual(a.foto, b.foto);
  assert.throws(() => { a.foto.cabecera.estado_general = 'FALLA'; }, TypeError);
});

test('estructura: foto sin claves del texto que no estén en el esquema (orden de §4.2)', () => {
  const r = validarFoto(fotoTexto());
  assert.deepEqual(Object.keys(r.foto), ['esquema', 'generada', 'cabecera', 'nodos', 'bandeja', 'eventos']);
  assert.deepEqual(Object.keys(r.foto.nodos), ['ceo_idc', 'lider', 'fabrica_pi', 'desarrollo_pi',
    'fabrica_inv', 'desarrollo_inv', 'fabrica_cerebro', 'desarrollo_cerebro', 'auditoria', 'parte_diario',
    'github', 'google_mcp', 'vps', 'cloudflare', 'telegram', 'produccion']);
});

test('estructura: esquema distinto de "cerebro-2" -> ESQUEMA, antes que CAMPO', () => {
  rechaza(conCambio((f) => { f.esquema = 'cerebro-1'; }), 'ESQUEMA');
  rechaza(conCambio((f) => { f.esquema = 'cerebro-2 '; }), 'ESQUEMA');
  rechaza(conCambio((f) => { f.esquema = ''; }), 'ESQUEMA');
  rechaza('{"esquema":"cerebro-1"}', 'ESQUEMA');
  rechaza('{"esquema":"cerebro-1","extra":1}', 'ESQUEMA');
});

test('estructura: esquema ausente -> CAMPO; esquema que no es texto -> TIPO', () => {
  rechaza('{}', 'CAMPO');
  rechaza('{"generada":"2026-12-17T10:20-05:00"}', 'CAMPO');
  for (const v of [1, null, true, [], {}]) rechaza(conCambio((f) => { f.esquema = v; }), 'TIPO');
});

test('estructura: clave de más en cada objeto -> CAMPO (incluidas las del prototipo)', () => {
  const sitios = [[], ['cabecera'], ['nodos'], ['nodos', 'lider'], ['nodos', 'github'],
    ['nodos', 'produccion'], ['nodos', 'ceo_idc'], ['eventos', 0], ['eventos', 4]];
  const claves = ['extra', '__proto__', 'constructor', 'prototype', 'toString', 'hasOwnProperty'];
  for (const sitio of sitios) {
    for (const clave of claves) {
      const texto = conCambio((f) => {
        const objetivo = sitio.reduce((o, k) => o[k], f);
        Object.defineProperty(objetivo, clave, { value: 1, enumerable: true, configurable: true, writable: true });
      });
      assert.ok(texto.includes(`"${clave}":1`), `${clave} en el texto`);
      rechaza(texto, 'CAMPO', `${sitio.join('.')}.${clave}`);
    }
  }
});

test('estructura: direccion o bandeja dentro de nodos -> CAMPO', () => {
  for (const clave of ['direccion', 'bandeja']) {
    rechaza(conCambio((f) => { f.nodos[clave] = {}; }), 'CAMPO', clave);
    rechaza(conCambio((f) => { f.nodos[clave] = { estado: 'ACTIVO' }; }), 'CAMPO', clave);
  }
});

test('estructura: quitar cualquier clave de la foto -> CAMPO (todas las rutas)', () => {
  const rutas = rutasDeClaves(fotoObjeto());
  assert.ok(rutas.length >= 60, `rutas: ${rutas.length}`);
  for (const ruta of rutas) {
    const texto = conCambio((f) => { delete padre(f, ruta)[ruta.at(-1)]; });
    rechaza(texto, 'CAMPO', ruta.join('.'));
  }
});

test('estructura: objeto de más o de menos en un nodo -> CAMPO, y un rol con dos campos', () => {
  rechaza(conCambio((f) => { f.nodos.lider = { estado: 'ACTIVO', hora: '10:00' }; }), 'CAMPO');
  rechaza(conCambio((f) => { f.nodos.lider = {}; }), 'CAMPO');
  rechaza(conCambio((f) => { f.nodos.github = { estado: 'ACTIVO' }; }), 'CAMPO');
  rechaza(conCambio((f) => { f.nodos.produccion = { estado: 'SANO' }; }), 'CAMPO');
});

test('estructura: CAMPO del objeto se decide antes que el TIPO de sus campos', () => {
  rechaza(conCambio((f) => { f.cabecera.extra = 1; f.cabecera.bandeja_abiertos = 'x'; }), 'CAMPO');
});

test('estructura: raíz que no es objeto -> TIPO', () => {
  for (const t of ['[]', '"x"', 'null', '5', 'true', '[{}]']) rechaza(t, 'TIPO', t);
});

test('estructura: contenedores que no son del tipo pedido -> TIPO', () => {
  for (const v of [[], null, 'x', 5, true]) {
    for (const ruta of [['cabecera'], ['nodos'], ['nodos', 'lider'], ['nodos', 'github'],
      ['nodos', 'produccion'], ['eventos', 0], ['eventos', 3]]) {
      rechaza(conCambio((f) => { padre(f, ruta)[ruta.at(-1)] = v; }), 'TIPO', `${ruta.join('.')}=${JSON.stringify(v)}`);
    }
  }
  for (const v of [{}, null, 'x', 5, true]) rechaza(conCambio((f) => { f.eventos = v; }), 'TIPO', 'eventos');
});

test('estructura: valores con tipo equivocado en cada campo -> TIPO', () => {
  const casos = [
    [['generada'], null], [['generada'], 5],
    [['cabecera', 'estado_general'], 0], [['cabecera', 'estado_general'], null],
    [['cabecera', 'bandeja_abiertos'], '3'], [['cabecera', 'bandeja_abiertos'], true],
    [['cabecera', 'bandeja_abiertos'], null], [['cabecera', 'bandeja_abiertos'], []],
    [['cabecera', 'odin_sincronizado'], 1], [['cabecera', 'odin_sincronizado'], 'true'],
    [['cabecera', 'odin_sincronizado'], null],
    [['cabecera', 'odin_pendientes'], 0], [['cabecera', 'odin_pendientes'], null],
    [['cabecera', 'odin_ultima_sync'], 1007], [['cabecera', 'odin_ultima_sync'], true],
    [['nodos', 'lider', 'estado'], 0], [['nodos', 'lider', 'estado'], null],
    [['nodos', 'ceo_idc', 'estado'], ['ACTIVO']],
    [['nodos', 'github', 'commits_hoy'], '12'], [['nodos', 'github', 'commits_hoy'], null],
    [['nodos', 'produccion', 'estado'], 1], [['nodos', 'produccion', 'arriba'], '4'],
    [['nodos', 'produccion', 'total'], null],
    [['eventos', 0, 'hora'], 1015], [['eventos', 0, 'hora'], null],
    [['eventos', 0, 'tipo'], 1], [['eventos', 0, 'tipo'], null],
    [['eventos', 0, 'de'], 1], [['eventos', 0, 'para'], 1], [['eventos', 0, 'para'], true],
    [['eventos', 0, 'repo'], 1], [['eventos', 0, 'producto'], 1], [['eventos', 0, 'cantidad'], '2'],
  ];
  for (const [ruta, valor] of casos) {
    rechaza(conCambio((f) => { padre(f, ruta)[ruta.at(-1)] = valor; }), 'TIPO',
      `${ruta.join('.')}=${JSON.stringify(valor)}`);
  }
});

test('estructura: los nulos permitidos no dan TIPO', () => {
  const r = validarFoto(conCambio((f) => { f.cabecera.odin_ultima_sync = null; }));
  assert.equal(r.ok, true);
  assert.equal(r.foto.cabecera.odin_ultima_sync, null);
  assert.equal(r.foto.eventos[0].repo, null);
});

test('estructura: una foto con eventos vacíos es válida', () => {
  const r = validarFoto(conCambio((f) => { f.eventos = []; }));
  assert.equal(r.ok, true);
  assert.deepEqual(r.foto.eventos, []);
});
