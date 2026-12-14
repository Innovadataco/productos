import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizarRol, limpiarTexto } from '../../recolector/roles.mjs';
import { ROLES } from '../../recolector/constantes.mjs';

test('roles: "el Lider de Fabrica (sesion nueva)" es lider', () => {
  assert.equal(normalizarRol('el Líder de Fábrica (sesión nueva)'), 'lider');
});

test('roles: los nombres actuales de la tabla de INICIO', () => {
  const casos = {
    'Líder de Fábrica': 'lider',
    'Fábrica PI': 'fabrica_pi',
    'Desarrollo PI': 'desarrollo_pi',
    'Fábrica Inv': 'fabrica_inv',
    'Desarrollo Inv': 'desarrollo_inv',
    'Fábrica Cerebro': 'fabrica_cerebro',
    'Desarrollo Cerebro': 'desarrollo_cerebro',
    'CEO IDC': 'ceo_idc',
  };
  for (const [texto, rol] of Object.entries(casos)) assert.equal(normalizarRol(texto), rol, texto);
});

test('roles: los alias anteriores', () => {
  const casos = {
    'CEO-PI': 'lider',
    'CEO-Dev': 'lider',
    'CEO Protección Infantil': 'lider',
    'CEO Inversiones': 'fabrica_inv',
    'Fábrica Inversiones': 'desarrollo_inv',
  };
  for (const [texto, rol] of Object.entries(casos)) assert.equal(normalizarRol(texto), rol, texto);
});

test('roles: ignora mayusculas, tildes, articulo, parentesis y espacios de mas', () => {
  const variantes = ['LA  fábrica   pi', 'el FABRICA PI (sesión 2)', '  fabrica-pi  ', 'Fabrica PI (antes CEO) '];
  for (const v of variantes) assert.equal(normalizarRol(v), 'fabrica_pi', v);
});

test('roles: NFC y NFD dan el mismo rol', () => {
  assert.equal(normalizarRol('Líder de Fábrica'), 'lider');
  assert.equal(normalizarRol('Líder de Fábrica'), 'lider');
});

test('roles: persona inventada, Direccion y vacios dan null', () => {
  for (const t of ['Marta Inventada', 'Pedro Ejemplo', 'Dirección', 'dirección', '', '   ', '()', 'Fábrica']) {
    assert.equal(normalizarRol(t), null, t);
  }
});

test('roles: tipos que no son texto dan null y no lanzan', () => {
  for (const t of [undefined, null, 5, {}, [], true]) assert.equal(normalizarRol(t), null);
});

test('roles: un texto largo con un rol dentro no se reconoce', () => {
  assert.equal(normalizarRol('Fábrica PI ' + 'x'.repeat(300)), null);
  assert.equal(normalizarRol('mensaje de Fábrica PI sobre otra cosa'), null);
});

test('roles: todo valor devuelto pertenece a la lista cerrada de roles', () => {
  const textos = ['CEO IDC', 'Líder de Fábrica', 'CEO-PI', 'Desarrollo Cerebro', 'Fábrica Cerebro', 'Desarrollo PI', 'Desarrollo Inv', 'Fábrica Inv', 'Fábrica PI'];
  for (const t of textos) assert.ok(ROLES.includes(normalizarRol(t)), t);
});

test('roles: limpiarTexto da la forma normalizada que sirve de clave', () => {
  assert.equal(limpiarTexto('el Líder de Fábrica (sesión nueva)'), 'lider de fabrica');
  assert.equal(limpiarTexto('Marta  Inventada'), 'marta inventada');
  assert.equal(limpiarTexto(null), '');
});
