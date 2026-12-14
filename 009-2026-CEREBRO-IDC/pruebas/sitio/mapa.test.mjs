// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LIENZO, NODO, NODOS, LINEAS, ruta } from '../../sitio/app/mapa.mjs';

/** FORMA §4: columnas x = 26, 246, 466, 686, 906 y filas y = 28, 168, 308, 448. */
const COLUMNAS = [26, 246, 466, 686, 906];
const FILAS = [28, 168, 308, 448];

/** FORMA §4, tabla del mapa: [nodo, columna, fila]. */
const CELDAS = [
  ['direccion', 1, 1],
  ['ceo_idc', 1, 2], ['bandeja', 2, 2], ['lider', 3, 2], ['fabrica_pi', 4, 2], ['desarrollo_pi', 5, 2],
  ['github', 2, 3], ['fabrica_inv', 4, 3], ['desarrollo_inv', 5, 3],
  ['produccion', 2, 4], ['fabrica_cerebro', 4, 4], ['desarrollo_cerebro', 5, 4],
];

/** FORMA §4, «Líneas fijas»: las 11, sin orden de pareja. */
const PAREJAS = [
  ['direccion', 'ceo_idc'], ['ceo_idc', 'bandeja'], ['bandeja', 'lider'], ['lider', 'fabrica_pi'],
  ['fabrica_pi', 'desarrollo_pi'], ['lider', 'fabrica_inv'], ['lider', 'fabrica_cerebro'],
  ['fabrica_inv', 'desarrollo_inv'], ['fabrica_cerebro', 'desarrollo_cerebro'],
  ['bandeja', 'github'], ['github', 'produccion'],
];

const clave = (/** @type {string[]} */ par) => [...par].sort().join('|');

/** @param {string} id */
function centro(id) {
  const n = /** @type {any} */ (NODOS.get(id));
  return [n.x + 84, n.y + 32];
}

test('lienzo de 1090 × 528 con cuadrícula de 28 y nodos de 168 × 64', () => {
  assert.deepEqual(LIENZO, { ancho: 1090, alto: 528, cuadricula: 28 });
  assert.deepEqual(NODO, { ancho: 168, alto: 64 });
});

test('los 12 nodos están en sus celdas de la cuadrícula de FORMA §4', () => {
  assert.equal(NODOS.size, 12);
  for (const [id, col, fila] of CELDAS) {
    const n = NODOS.get(String(id));
    assert.ok(n, String(id));
    assert.deepEqual([n.x, n.y, n.ancho, n.alto], [COLUMNAS[Number(col) - 1], FILAS[Number(fila) - 1], 168, 64], String(id));
  }
});

test('ningún nodo se sale del lienzo ni se pisa con otro', () => {
  const lista = [...NODOS.values()];
  assert.equal(lista.length, 12);
  for (const n of lista) {
    assert.ok(n.x >= 0 && n.y >= 0 && n.x + n.ancho <= LIENZO.ancho && n.y + n.alto <= LIENZO.alto, n.id);
  }
  for (const a of lista) {
    for (const b of lista) {
      if (a === b) continue;
      const separados = a.x + a.ancho <= b.x || b.x + b.ancho <= a.x || a.y + a.alto <= b.y || b.y + b.alto <= a.y;
      assert.ok(separados, `${a.id} pisa ${b.id}`);
    }
  }
});

test('las tablas del mapa son inmutables y no encuentran claves de prototipo', () => {
  assert.throws(() => NODOS.set('x', /** @type {any} */ (1)));
  assert.ok(Object.isFrozen(LINEAS));
  assert.ok(Object.isFrozen(LINEAS[0]));
  assert.ok(Object.isFrozen(LINEAS[0].puntos));
  for (const k of ['constructor', '__proto__', 'toString']) assert.equal(NODOS.get(k), undefined, k);
});

test('hay exactamente las 11 líneas fijas de FORMA §4, sin repetir', () => {
  assert.equal(LINEAS.length, 11);
  assert.deepEqual(LINEAS.map((l) => clave(l.entre)).sort(), PAREJAS.map(clave).sort());
  assert.equal(new Set(LINEAS.map((l) => l.id)).size, 11);
});

test('cada línea es ortogonal, nace y muere en el borde de sus dos nodos', () => {
  /** @param {number[]} p @param {string} id */
  const enBorde = (p, id) => {
    const n = /** @type {any} */ (NODOS.get(id));
    const dentroX = p[0] >= n.x && p[0] <= n.x + n.ancho;
    const dentroY = p[1] >= n.y && p[1] <= n.y + n.alto;
    const sobreBorde = p[0] === n.x || p[0] === n.x + n.ancho || p[1] === n.y || p[1] === n.y + n.alto;
    return dentroX && dentroY && sobreBorde;
  };
  assert.equal(LINEAS.length, 11);
  for (const l of LINEAS) {
    for (let i = 1; i < l.puntos.length; i += 1) {
      const [a, b] = [l.puntos[i - 1], l.puntos[i]];
      assert.ok(a[0] === b[0] || a[1] === b[1], `${l.id} tramo ${i} no es recto`);
    }
    const [a, b] = l.entre;
    const primero = l.puntos[0];
    const ultimo = l.puntos[l.puntos.length - 1];
    assert.ok(enBorde(primero, a), `${l.id} no nace en ${a}`);
    assert.ok(enBorde(ultimo, b), `${l.id} no muere en ${b}`);
  }
});

test('la bajada del Líder sale de (550, 232), baja por x = 550 y llega a Fábrica Inv y Fábrica Cerebro', () => {
  const buscar = (/** @type {string} */ otro) => LINEAS.find((l) => clave(l.entre) === clave(['lider', otro]));
  assert.deepEqual(buscar('fabrica_inv')?.puntos, [[550, 232], [550, 340], [686, 340]]);
  assert.deepEqual(buscar('fabrica_cerebro')?.puntos, [[550, 232], [550, 480], [686, 480]]);
});

test('ruta con línea fija: sigue la línea de «de» a «para»', () => {
  const r = /** @type {any} */ (ruta('lider', 'fabrica_pi'));
  assert.equal(r.ok, true);
  assert.deepEqual(r.puntos, [[634, 200], [686, 200]]);
  assert.ok(r.linea);
});

test('ruta con línea fija, al revés: mismos puntos en sentido contrario y la misma línea', () => {
  const ida = /** @type {any} */ (ruta('lider', 'fabrica_pi'));
  const vuelta = /** @type {any} */ (ruta('fabrica_pi', 'lider'));
  assert.equal(vuelta.linea, ida.linea);
  assert.deepEqual(vuelta.puntos, [[686, 200], [634, 200]]);
});

test('ruta por la bajada, también al revés', () => {
  const baja = /** @type {any} */ (ruta('lider', 'fabrica_cerebro'));
  const sube = /** @type {any} */ (ruta('fabrica_cerebro', 'lider'));
  assert.deepEqual(baja.puntos, [[550, 232], [550, 480], [686, 480]]);
  assert.deepEqual(sube.puntos, [[686, 480], [550, 480], [550, 232]]);
});

test('sin línea fija entre los dos: ruta recta de centro a centro y sin línea', () => {
  const r = /** @type {any} */ (ruta('desarrollo_cerebro', 'github'));
  assert.equal(r.ok, true);
  assert.equal(r.linea, null);
  assert.deepEqual(r.puntos, [centro('desarrollo_cerebro'), centro('github')]);
  assert.deepEqual(r.puntos, [[990, 480], [330, 340]]);
  const ceo = /** @type {any} */ (ruta('ceo_idc', 'lider'));
  assert.equal(ceo.linea, null);
  assert.deepEqual(ceo.puntos, [[110, 200], [550, 200]]);
});

test('sin «de», con nodos desconocidos o iguales: no hay ruta', () => {
  const sin = { ok: false };
  for (const de of [null, undefined, '', 'constructor', '__proto__', 'toString', 5, {}, 'nodo-inexistente']) {
    assert.deepEqual(ruta(de, 'lider'), sin, String(de));
  }
  for (const para of [null, undefined, 'constructor', '__proto__', 'toString', 5]) {
    assert.deepEqual(ruta('lider', para), sin, String(para));
  }
  assert.deepEqual(ruta('lider', 'lider'), sin);
});

test('los resultados de ruta están congelados y no comparten arreglos con la tabla', () => {
  const r = /** @type {any} */ (ruta('lider', 'fabrica_pi'));
  assert.ok(Object.isFrozen(r));
  assert.ok(Object.isFrozen(r.puntos));
  assert.ok(Object.isFrozen(r.puntos[0]));
  const otra = /** @type {any} */ (ruta('lider', 'fabrica_pi'));
  assert.deepEqual(otra.puntos, r.puntos);
});
