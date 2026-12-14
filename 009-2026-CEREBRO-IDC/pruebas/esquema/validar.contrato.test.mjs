// S8: contrato de validarFoto con F3, F4 y el que publica: forma exacta, sin fugas, sin estado.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validarFoto, CODIGOS } from '../../sitio/esquema/validar.mjs';
import { fotoTexto, conCambios, conCrudo, rellenarA, produccion } from './apoyo.mjs';

/** Anidamiento muy por encima de 8 niveles y por debajo del tope de bytes. */
const HOSTIL = 2 ** 15;

const MARCADOR = 'ZZMARCADORZZ';

/** Una entrada por código, con el marcador plantado donde cabe. */
function bateria() {
  const base = fotoTexto();
  return [
    ['TAMANO', rellenarA(base, 65537)],
    ['NO_ASCII', base.replace('"10:15"', `"${MARCADOR}１"`)],
    ['JSON', `{"${MARCADOR}":`],
    ['DUPLICADA', base.replace('{\n', `{\n  "${MARCADOR}": 1,\n  "${MARCADOR}": 2,\n`)],
    ['ESQUEMA', base.replace('cerebro-1', MARCADOR)],
    ['CAMPO', base.replace('"esquema"', `"${MARCADOR}": 1, "esquema"`)],
    ['TIPO', conCambios([[['cabecera', 'bandeja_abiertos'], MARCADOR]])],
    ['LISTA', conCambios([[['cabecera', 'estado_general'], MARCADOR]])],
    ['FORMATO', conCambios([[['generada'], MARCADOR]])],
    ['RANGO', conCrudo(['cabecera', 'bandeja_abiertos'], '123456789')],
    ['CONDICION', conCambios([[['eventos', 0, 'repo'], null], [['eventos', 0, 'producto'], 'pi']])],
    ['COHERENCIA', conCambios(produccion('SANO', 3, 4))],
  ];
}

test('contrato: la batería cubre los 12 códigos y cada uno sale con su caso', () => {
  const vistos = new Set();
  for (const [esperado, texto] of bateria()) {
    assert.equal(validarFoto(texto).codigo, esperado, esperado);
    vistos.add(esperado);
  }
  assert.deepEqual([...vistos].sort(), [...CODIGOS].sort());
});

test('contrato: cada rechazo es exactamente {ok:false, codigo}, congelado, con código de la lista', () => {
  for (const [esperado, texto] of bateria()) {
    const r = validarFoto(texto);
    assert.deepEqual(Object.keys(r), ['ok', 'codigo'], esperado);
    assert.equal(r.ok, false);
    assert.ok(CODIGOS.includes(r.codigo));
    assert.ok(Object.isFrozen(r), esperado);
    assert.deepEqual(Object.getOwnPropertyNames(r).sort(), ['codigo', 'ok']);
    assert.equal(Object.getOwnPropertySymbols(r).length, 0);
  }
});

test('contrato: ni el valor ni la clave plantados salen en el resultado ni en su texto', () => {
  for (const [esperado, texto] of bateria()) {
    const r = validarFoto(texto);
    assert.ok(!JSON.stringify(r).includes(MARCADOR), esperado);
    assert.ok(!String(r.codigo).includes(MARCADOR));
    assert.ok(!Object.prototype.hasOwnProperty.call(r, 'foto'), esperado);
  }
});

test('contrato: el éxito es exactamente {ok:true, foto}, congelado en todos los niveles', () => {
  const r = validarFoto(fotoTexto());
  assert.deepEqual(Object.keys(r), ['ok', 'foto']);
  assert.ok(Object.isFrozen(r));
  const pila = [r.foto];
  while (pila.length > 0) {
    const v = pila.pop();
    if (v !== null && typeof v === 'object') {
      assert.ok(Object.isFrozen(v));
      pila.push(...Object.values(v));
    }
  }
});

test('contrato: asignar sobre foto lanza TypeError en cualquier nivel', () => {
  const { foto } = validarFoto(fotoTexto());
  assert.throws(() => { foto.esquema = 'x'; }, TypeError);
  assert.throws(() => { foto.cabecera.bandeja_abiertos = 1; }, TypeError);
  assert.throws(() => { foto.nodos.lider.estado = 'SIN_DATO'; }, TypeError);
  assert.throws(() => { foto.eventos.push({}); }, TypeError);
  assert.throws(() => { foto.eventos[0].hora = '00:00'; }, TypeError);
  assert.throws(() => { foto.nueva = 1; }, TypeError);
});

test('contrato: sin estado entre llamadas (mismo resultado en cualquier orden, repetido)', () => {
  const entradas = [...bateria().map(([, t]) => t), fotoTexto(), 5, undefined];
  const ida = entradas.map((t) => validarFoto(t));
  const vuelta = [...entradas].reverse().map((t) => validarFoto(t)).reverse();
  assert.deepEqual(ida, vuelta);
  assert.deepEqual(entradas.map((t) => validarFoto(t)), ida);
  const a = validarFoto(fotoTexto());
  const b = validarFoto(fotoTexto());
  assert.notEqual(a.foto, b.foto);
  assert.notEqual(a.foto.eventos, b.foto.eventos);
});

test('contrato: lo que sale como foto se vuelve a validar igual (idempotencia)', () => {
  const { foto } = validarFoto(fotoTexto());
  assert.deepEqual(validarFoto(JSON.stringify(foto)).foto, foto);
});

/** Generador pseudoaleatorio propio (mulberry32), con semilla fija. */
function generador(semilla) {
  let estado = semilla >>> 0;
  return () => {
    estado = (estado + 0x6d2b79f5) >>> 0;
    let t = estado;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PIEZAS = ['"', '{', '}', '[', ']', ',', ':', 'null', 'true', '-1', '1.5', '1e2', '"__proto__"', '\\u00e9',
  '\\n', '１', ' ', '99999', '""', ' ', '\t', '"estado"', 'NOMINAL', '10:15', '\u0000'];

function mutar(base, azar) {
  const n = base.length;
  const i = Math.floor(azar() * n);
  const j = Math.min(n, i + 1 + Math.floor(azar() * 8));
  const pieza = PIEZAS[Math.floor(azar() * PIEZAS.length)];
  switch (Math.floor(azar() * 6)) {
    case 0: return base.slice(0, i) + base.slice(j);
    case 1: return base.slice(0, i) + pieza + base.slice(j);
    case 2: return base.slice(0, i) + pieza + base.slice(i);
    case 3: return base.slice(0, i);
    case 4: return base.slice(0, i) + base.slice(i, j) + base.slice(i);
    default: return mutar(mutar(base, azar), azar);
  }
}

test('contrato: 2 000 mutaciones al azar (semilla fija) dan ok o un código de la lista, sin lanzar', () => {
  const azar = generador(20261213);
  const base = fotoTexto();
  const codigos = new Map();
  let aceptadas = 0;
  for (let i = 0; i < 2000; i += 1) {
    const texto = mutar(base, azar);
    const r = validarFoto(texto);
    assert.ok(Object.isFrozen(r));
    if (r.ok) {
      aceptadas += 1;
      assert.deepEqual(Object.keys(r), ['ok', 'foto']);
      assert.equal(validarFoto(JSON.stringify(r.foto)).ok, true, 'una foto aceptada se re-valida');
    } else {
      assert.deepEqual(Object.keys(r), ['ok', 'codigo']);
      assert.ok(CODIGOS.includes(r.codigo), r.codigo);
      codigos.set(r.codigo, (codigos.get(r.codigo) ?? 0) + 1);
    }
  }
  assert.ok(aceptadas > 0 && aceptadas < 2000, `aceptadas: ${aceptadas}`);
  assert.ok(codigos.size >= 5, `códigos distintos: ${[...codigos.keys()].join(',')}`);
  assert.equal(({}).x, undefined);
  assert.deepEqual(Object.keys(Object.prototype), []);
});

test('contrato: entradas hostiles no lanzan y no contaminan el prototipo', () => {
  const hostiles = ['{"__proto__":{"polluted":1}}', '{"constructor":{"prototype":{"polluted":1}}}',
    '['.repeat(HOSTIL), '{"a":'.repeat(HOSTIL), '\u0000'.repeat(100), '"'.repeat(65536), ' '.repeat(65536)];
  for (const t of hostiles) {
    const r = validarFoto(t);
    assert.equal(r.ok, false);
    assert.ok(CODIGOS.includes(r.codigo));
  }
  assert.equal(({}).polluted, undefined);
});
