// delta.mjs: diferencia(a, b) y aplicar(foto, delta), puro y compartido (servidor y página).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diferencia, aplicar, esVacio } from '../../sitio/esquema/delta.mjs';
import { validarFoto } from '../../sitio/esquema/validar.mjs';
import { fotoObjeto, fotoTexto } from './apoyo.mjs';

const idaYVuelta = (a, b) => {
  const r = aplicar(a, diferencia(a, b));
  assert.equal(r.ok, true);
  assert.deepEqual(r.foto, b);
  return r.foto;
};

test('delta: ida y vuelta, aplicar(a, diferencia(a, b)) es b (campo suelto, anidado, lista y nulos)', () => {
  const a = fotoObjeto();
  const b = fotoObjeto();
  b.cabecera.estado_general = 'ATENCION';
  b.nodos.lider.estado = 'EN_PAUSA';
  b.nodos.lider.ultima_texto = 'otro texto «nuevo» con <b>etiqueta</b>\ny salto';
  b.nodos.ceo_idc.ultima_hora = '10:30';
  b.nodos.ceo_idc.ultima_texto = 'algo';
  b.nodos.github.commits_hoy = 13;
  b.bandeja[0].titulo = 'Título nuevo';
  b.eventos[0].texto = null;
  idaYVuelta(a, b);
});

test('delta: ida y vuelta con listas que crecen, encogen o vacían (bandeja y eventos)', () => {
  const a = fotoObjeto();
  const b = fotoObjeto();
  b.eventos = [{ ...a.eventos[3], hora: '10:30' }, ...a.eventos];
  b.bandeja = [];
  b.cabecera.bandeja_abiertos = 0;
  idaYVuelta(a, b);
  idaYVuelta(b, a);
  const c = fotoObjeto();
  c.eventos = c.eventos.slice(2);
  idaYVuelta(a, c);
});

test('delta: dos fotos iguales dan un delta vacío; aplicarlo devuelve la misma foto', () => {
  const a = fotoObjeto();
  const d = diferencia(a, fotoObjeto());
  assert.equal(esVacio(d), true);
  assert.deepEqual(d, { pon: [], quita: [] });
  assert.deepEqual(aplicar(a, d).foto, a);
});

test('delta: solo lleva lo que cambió (un campo -> un cambio)', () => {
  const a = fotoObjeto();
  const b = fotoObjeto();
  b.nodos.github.commits_hoy = 99;
  assert.deepEqual(diferencia(a, b), { pon: [{ ruta: ['nodos', 'github', 'commits_hoy'], valor: 99 }], quita: [] });
});

test('delta: es puro: no cambia a, b ni la foto ni el delta; el resultado es nuevo', () => {
  const a = fotoObjeto();
  const b = fotoObjeto();
  b.cabecera.estado_general = 'FALLA';
  b.eventos.pop();
  const copiaA = structuredClone(a);
  const copiaB = structuredClone(b);
  const d = diferencia(a, b);
  const copiaD = structuredClone(d);
  const r = aplicar(a, d);
  assert.deepEqual(a, copiaA);
  assert.deepEqual(b, copiaB);
  assert.deepEqual(d, copiaD);
  assert.notEqual(r.foto, a);
  assert.notEqual(r.foto.nodos, a.nodos);
  r.foto.nodos.lider.estado = 'SIN_DATO';
  assert.equal(a.nodos.lider.estado, 'TRABAJANDO');
});

test('delta: el resultado, serializado, pasa por validarFoto igual que la foto de b', () => {
  const a = fotoObjeto();
  const b = fotoObjeto();
  b.bandeja[0].fecha = '2027-01-15 09:30'; // el texto de sesión ya no viaja: el delta se prueba con la fecha, que conserva su formato
  const r = aplicar(a, diferencia(a, b));
  const v = validarFoto(JSON.stringify(r.foto));
  assert.equal(v.ok, true);
  assert.equal(v.foto.bandeja[0].fecha, b.bandeja[0].fecha);
  assert.equal(validarFoto(fotoTexto()).ok, true);
});

test('delta: viaja como JSON (sobrevive a stringify y parse)', () => {
  const a = fotoObjeto();
  const b = fotoObjeto();
  b.bandeja[0].cuerpo = 'línea 1\nlínea 2 "comillas"';
  b.nodos.lider.ultima_texto = null;
  b.nodos.lider.ultima_hora = null;
  const d = JSON.parse(JSON.stringify(diferencia(a, b)));
  assert.deepEqual(aplicar(a, d).foto, b);
});

test('delta: un delta mal formado o con ruta que no existe se rechaza sin lanzar', () => {
  const a = fotoObjeto();
  const malos = [null, undefined, 5, 'x', [], {}, { pon: 1, quita: [] }, { pon: [], quita: 'x' },
    { pon: [{ ruta: [], valor: 1 }], quita: [] }, { pon: [{ ruta: 'a', valor: 1 }], quita: [] },
    { pon: [{ ruta: ['no', 'existe', 'x'], valor: 1 }], quita: [] },
    { pon: [{ ruta: ['cabecera', 3], valor: 1 }], quita: [] },
    { pon: [{ ruta: ['eventos', 99, 'hora'], valor: '10:00' }], quita: [] },
    { pon: [{ ruta: ['cabecera', 'x'], valor: undefined }], quita: [] },
    { pon: [], quita: [['no', 'existe']] }, { pon: [], quita: [[]] }];
  for (const d of malos) assert.deepEqual(aplicar(a, d), { ok: false }, JSON.stringify(d));
  assert.deepEqual(aplicar(null, { pon: [], quita: [] }), { ok: false });
  assert.deepEqual(aplicar([], { pon: [], quita: [] }), { ok: false });
});

test('delta: __proto__, constructor y prototype no se aceptan como ruta y no contaminan', () => {
  const a = fotoObjeto();
  for (const clave of ['__proto__', 'constructor', 'prototype']) {
    assert.deepEqual(aplicar(a, { pon: [{ ruta: [clave, 'polluted'], valor: 1 }], quita: [] }), { ok: false }, clave);
    assert.deepEqual(aplicar(a, { pon: [{ ruta: ['cabecera', clave], valor: { polluted: 1 } }], quita: [] }), { ok: false }, clave);
  }
  assert.equal(({}).polluted, undefined);
});

test('delta: una clave que aparece o desaparece se maneja con pon y quita', () => {
  const a = { x: { y: 1, z: 2 } };
  const b = { x: { y: 1, w: 3 } };
  const d = diferencia(a, b);
  assert.deepEqual(d.quita, [['x', 'z']]);
  assert.deepEqual(aplicar(a, d).foto, b);
});

test('delta: 10 000 pares al azar (semilla fija) hacen la ida y vuelta', () => {
  let semilla = 20261213;
  const azar = () => { semilla = (Math.imul(semilla, 1664525) + 1013904223) >>> 0; return semilla / 4294967296; };
  const textos = ['a', 'b', 'ñ', '"q"', '<i>', 'x\ny', '', 'texto largo '.repeat(5)];
  const al = (lista) => lista[Math.floor(azar() * lista.length)];
  const mutar = (foto) => {
    const f = structuredClone(foto);
    const n = Math.floor(azar() * 4);
    for (let i = 0; i < n; i += 1) {
      const que = Math.floor(azar() * 5);
      if (que === 0) f.nodos[al(['lider', 'fabrica_pi'])].ultima_texto = al(textos);
      else if (que === 1) f.eventos.splice(Math.floor(azar() * 3), Math.floor(azar() * 3), { ...f.eventos[3], texto: al(textos) });
      else if (que === 2) f.bandeja = f.bandeja.slice(Math.floor(azar() * 2));
      else if (que === 3) f.cabecera.bandeja_abiertos = Math.floor(azar() * 99);
      else f.nodos.github.commits_hoy = Math.floor(azar() * 999);
    }
    return f;
  };
  let a = fotoObjeto();
  for (let i = 0; i < 10000; i += 1) {
    const b = mutar(a);
    assert.deepEqual(aplicar(a, diferencia(a, b)).foto, b);
    a = i % 50 === 0 ? fotoObjeto() : b;
  }
});
