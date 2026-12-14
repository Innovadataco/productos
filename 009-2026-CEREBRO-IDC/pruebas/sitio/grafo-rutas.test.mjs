// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CAJAS, LINEAS, INTEGRACIONES, LINEA_POR_ID, CAJA_POR_ID } from '../../sitio/app/grafo-tabla.mjs';
import { ruta, crearRutas } from '../../sitio/app/grafo-rutas.mjs';

const IDS = CAJAS.map((c) => c.id);

test('la tabla fija tiene 19 cajas, 22 líneas y 6 integraciones, todas con ids únicos y extremos conocidos', () => {
  assert.equal(CAJAS.length, 19);
  assert.equal(LINEAS.length, 22);
  assert.equal(INTEGRACIONES.length, 6);
  assert.equal(new Set(IDS).size, 19);
  assert.equal(new Set(LINEAS.map((l) => l.id)).size, 22);
  for (const l of LINEAS) assert.ok(CAJA_POR_ID.has(l.a) && CAJA_POR_ID.has(l.b), l.id);
  for (const c of CAJAS) assert.ok(c.h >= 54 || c.tipo === 'rama', c.id);
});

test('bucle sobre todos los pares: empieza y termina en los extremos, cada tramo es una línea fija y no repite nodos', () => {
  let pares = 0;
  for (const a of IDS) {
    for (const b of IDS) {
      if (a === b) continue;
      const r = ruta(a, b);
      pares += 1;
      assert.equal(r.nodos[0], a, `${a}→${b}`);
      assert.equal(r.nodos.at(-1), b, `${a}→${b}`);
      assert.equal(r.tramos.length, r.nodos.length - 1, `${a}→${b}`);
      assert.equal(new Set(r.nodos).size, r.nodos.length, `${a}→${b} repite nodos`);
      r.tramos.forEach((t, i) => {
        const l = LINEA_POR_ID.get(t.id);
        assert.ok(l !== undefined, `${a}→${b}: ${t.id} no es una línea fija`);
        const [desde, hasta] = t.sentido === 1 ? [l.a, l.b] : [l.b, l.a];
        assert.deepEqual([desde, hasta], [r.nodos[i], r.nodos[i + 1]], `${a}→${b} tramo ${i}`);
      });
      for (const medio of r.nodos.slice(1, -1)) assert.ok(!INTEGRACIONES.includes(medio), `${a}→${b} pasa por la integración ${medio}`);
    }
  }
  assert.equal(pares, 19 * 18);
});

test('un nodo inexistente da error, también con los dos inexistentes y con valores que no son texto', () => {
  assert.throws(() => ruta('ceo_idc', 'nadie'), /nodo desconocido/);
  assert.throws(() => ruta('nadie', 'ceo_idc'), /nodo desconocido/);
  assert.throws(() => ruta('x', 'y'), /nodo desconocido/);
  assert.throws(() => ruta('constructor', 'lider'), /nodo desconocido/);
  assert.throws(() => ruta(null, 'lider'), /nodo desconocido/);
});

/** Seis rutas escritas a mano: nodos y largo (tramos). */
const A_MANO = [
  ['directa: CEO IDC → Líder', 'ceo_idc', 'lider', ['ceo_idc', 'lider']],
  ['Desarrollo PI → Fábrica Cerebro', 'desarrollo_pi', 'fabrica_cerebro', ['desarrollo_pi', 'fabrica_pi', 'lider', 'fabrica_cerebro']],
  ['lateral: Desarrollo Cerebro → Telegram', 'desarrollo_cerebro', 'telegram', ['desarrollo_cerebro', 'fabrica_cerebro', 'lider', 'telegram']],
  ['hacia Dirección: CEO IDC → Dirección, por el tronco', 'ceo_idc', 'direccion', ['ceo_idc', 'lider', 'fabrica_inv', 'bandeja', 'github', 'direccion']],
  ['Desarrollo Inv → Gmail·Drive·MCP', 'desarrollo_inv', 'google_mcp', ['desarrollo_inv', 'fabrica_inv', 'bandeja', 'github', 'google_mcp']],
  ['integración a integración: Auditoría → Parte diario', 'auditoria', 'parte_diario', ['auditoria', 'bandeja', 'parte_diario']],
];

for (const [nombre, a, b, nodos] of A_MANO) {
  test(`ruta a mano · ${nombre} (${nodos.length - 1} tramos)`, () => {
    const r = ruta(a, b);
    assert.deepEqual(r.nodos, nodos);
    assert.equal(r.tramos.length, nodos.length - 1);
  });
}

test('desempate, regla 1: una integración nunca sirve de paso aunque acorte (GitHub → Líder no va por Telegram)', () => {
  const r = ruta('github', 'lider');
  assert.deepEqual(r.nodos, ['github', 'bandeja', 'fabrica_inv', 'lider']);
  assert.equal(r.nodos.includes('telegram'), false);
});

test('desempate, regla 2: los tramos Fábrica→ODIN pesan 1,05, así que a igual largo la ruta va por el Líder', () => {
  assert.deepEqual(ruta('fabrica_pi', 'fabrica_cerebro').nodos, ['fabrica_pi', 'lider', 'fabrica_cerebro']);
  assert.deepEqual(ruta('desarrollo_pi', 'desarrollo_cerebro').nodos,
    ['desarrollo_pi', 'fabrica_pi', 'lider', 'fabrica_cerebro', 'desarrollo_cerebro']);
  for (const l of LINEAS.filter((x) => x.b === 'bandeja' && x.a.startsWith('fabrica_'))) assert.equal(l.peso, 105, l.id);
});

test('la misma ruta sale en cada lectura: dos tablas recién calculadas y la de siempre coinciden en los 342 pares', () => {
  const otra = crearRutas(CAJAS, LINEAS, INTEGRACIONES);
  const mas = crearRutas([...CAJAS], [...LINEAS], [...INTEGRACIONES]);
  for (const a of IDS) for (const b of IDS) {
    if (a === b) continue;
    assert.deepEqual(otra.ruta(a, b), ruta(a, b));
    assert.deepEqual(mas.ruta(a, b), ruta(a, b));
  }
});

test('de un nodo a sí mismo: ruta vacía con el nodo, sin tramos', () => {
  assert.deepEqual(ruta('lider', 'lider'), { nodos: ['lider'], tramos: [] });
});

test('crearRutas con un nodo sin línea: no hay ruta y lo dice', () => {
  const sola = [...CAJAS, { ...CAJAS[0], id: 'isla' }];
  assert.throws(() => crearRutas(sola, LINEAS, INTEGRACIONES).ruta('isla', 'lider'), /sin ruta/);
});

/**
 * Oráculo independiente: BFS sin pesos sobre la MISMA tabla de líneas, con la misma regla de que una integración
 * solo puede ser extremo (nunca paso). Devuelve el número mínimo de tramos entre dos cajas, o null si no hay.
 * @param {string} origen @param {string} destino
 */
function minimoDeTramos(origen, destino) {
  const vecinos = new Map(IDS.map((id) => [id, /** @type {string[]} */ ([])]));
  for (const l of LINEAS) { vecinos.get(l.a)?.push(l.b); vecinos.get(l.b)?.push(l.a); }
  const dist = new Map([[origen, 0]]);
  const cola = [origen];
  for (let i = 0; i < cola.length; i += 1) {
    const actual = cola[i];
    if (actual === destino) return dist.get(actual) ?? null;
    if (actual !== origen && INTEGRACIONES.includes(actual)) continue;
    for (const v of vecinos.get(actual) ?? []) if (!dist.has(v)) { dist.set(v, (dist.get(actual) ?? 0) + 1); cola.push(v); }
  }
  return null;
}

test('oráculo BFS sin pesos: en los 342 pares la ruta elegida tiene a lo sumo un tramo más que el mínimo (el 1,05 solo desempata)', () => {
  let pares = 0;
  let masLarga = 0;
  for (const a of IDS) {
    for (const b of IDS) {
      if (a === b) continue;
      const minimo = minimoDeTramos(a, b);
      assert.ok(minimo !== null, `${a}→${b} sin camino en el oráculo`);
      const elegida = ruta(a, b).tramos.length;
      assert.ok(elegida >= minimo, `${a}→${b}: ${elegida} < mínimo ${minimo}`);
      assert.ok(elegida <= minimo + 1, `${a}→${b}: ${elegida} tramos, el mínimo es ${minimo}`);
      if (elegida > minimo) masLarga += 1;
      pares += 1;
    }
  }
  assert.equal(pares, 342);
  assert.ok(masLarga < pares, 'la mayoría de las rutas son de largo mínimo');
});
