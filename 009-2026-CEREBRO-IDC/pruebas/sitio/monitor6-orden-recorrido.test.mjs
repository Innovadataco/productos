// @ts-check
/**
 * Orden de la lista «Proyectos · Recorrido» del Mapa vivo (orden 30-12-C, punto 5).
 *  - La PAGINA ordena la lista por estado: EN_CURSO, ESPERA, EN_PAUSA, CERRADO; dentro de cada estado, por codigo ascendente (como hoy).
 *    Con los datos de hoy (008, 009 y 010 en curso; 002, 006 y 007 en pausa): 008, 009, 010, 002, 006, 007.
 *  - Decision: un estado desconocido o null va AL FINAL (despues de CERRADO), tambien por codigo. Las filas sin codigo no tienen fila de recorrido (como hoy).
 *    El orden es estable: con el mismo estado y el mismo codigo se conserva el orden de entrada.
 *  - monitor.json no cambia de orden: la funcion no muta la lista que recibe.
 *  - Si un proyecto cambia de estado con la pagina abierta, SU fila se mueve (el mismo nodo, sin duplicarse), con el filtro y el foco intactos.
 *  - El desplegable de proyectos del panel sigue en el orden de siempre (no se reordena por estado).
 * Datos inventados.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { filasRecorrido, leerMonitor, ESTADOS_PROYECTO } from '../../sitio/app/monitor-modelo.mjs';
import { pintarMonitor } from '../../sitio/app/monitor-pintar.mjs';
import { pintarLateral } from '../../sitio/app/monitor-lateral.mjs';
import { ordenarHijos } from '../../sitio/app/monitor-dom.mjs';
import { crearDocMonitor } from './monitor-doc.mjs';

const TEXTO = readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
const SIN_TEMPORIZADOR = (/** @type {() => void} */ _fn, /** @type {number} */ _ms) => () => {};
const ESTADOS = ESTADOS_PROYECTO.map((e) => e.valor);

/** @param {string} codigo @param {string | null} estado @param {string} [id] */
const p = (codigo, estado, id = codigo.replace(/\D/g, '')) => ({ id, codigo, estado });
/** @param {{id: string}[]} filas */
const ids = (filas) => filas.map((x) => x.id);

// ---------- el orden (modelo) ----------

test('filasRecorrido: por estado (EN_CURSO, ESPERA, EN_PAUSA, CERRADO) y, dentro de cada uno, por codigo ascendente', () => {
  const hoy = [p('[002]', 'EN_PAUSA'), p('[006]', 'EN_PAUSA'), p('[007]', 'EN_PAUSA'), p('[008]', 'EN_CURSO'), p('[009]', 'EN_CURSO'), p('[010]', 'EN_CURSO')];
  assert.deepEqual(ids(filasRecorrido(hoy, null)), ['008', '009', '010', '002', '006', '007'], 'los datos de hoy');
  const mezcla = [p('[011]', 'CERRADO'), p('[012]', 'EN_PAUSA'), p('[013]', 'ESPERA'), p('[014]', 'EN_CURSO'), p('[001]', 'CERRADO'), p('[003]', 'ESPERA'), p('[005]', 'EN_CURSO'), p('[004]', 'EN_PAUSA')];
  assert.deepEqual(ids(filasRecorrido(mezcla, null)), ['005', '014', '003', '013', '004', '012', '001', '011']);
  assert.deepEqual(ids(filasRecorrido([...mezcla].reverse(), null)), ['005', '014', '003', '013', '004', '012', '001', '011'], 'no depende del orden de entrada');
});

test('filasRecorrido: un estado desconocido, null o ausente va al final (despues de CERRADO), tambien por codigo', () => {
  const lista = [p('[003]', null), p('[001]', 'INVENTADO'), p('[009]', 'CERRADO'), p('[002]', 'EN_CURSO'), { id: '004', codigo: '[004]' }, p('[005]', ''), p('[000]', 'cerrado')];
  assert.deepEqual(ids(filasRecorrido(lista, null)), ['002', '009', '000', '001', '003', '004', '005']);
});

test('filasRecorrido: las filas sin codigo no tienen fila de recorrido (como hoy), con cualquier estado', () => {
  const lista = [p('', 'EN_CURSO', 'sin'), p('[002]', 'EN_PAUSA'), p('', 'EN_PAUSA', 'sin2')];
  assert.deepEqual(ids(filasRecorrido(lista, null)), ['002']);
});

test('filasRecorrido: el empate de estado y codigo conserva el orden de entrada (estable); el mismo codigo con otro estado va por estado', () => {
  const lista = [p('[002]', 'EN_PAUSA', 'a'), p('[002]', 'EN_CURSO', 'b'), p('[002]', 'EN_PAUSA', 'c'), p('[002]', 'EN_CURSO', 'd'), p('[001]', 'EN_PAUSA', 'e')];
  assert.deepEqual(ids(filasRecorrido(lista, null)), ['b', 'd', 'e', 'a', 'c']);
  assert.deepEqual(ids(filasRecorrido([...lista].reverse(), null)), ['d', 'b', 'e', 'c', 'a']);
});

test('filasRecorrido: no cambia la lista que recibe (monitor.json no cambia de orden) y el filtro sigue dejando solo el elegido', () => {
  const lista = [p('[002]', 'EN_PAUSA'), p('[008]', 'EN_CURSO')];
  const copia = JSON.stringify(lista);
  filasRecorrido(lista, null);
  assert.equal(JSON.stringify(lista), copia);
  assert.deepEqual(ids(filasRecorrido(lista, '002')), ['002']);
  assert.deepEqual(ids(filasRecorrido(lista, 'no-existe')), []);
  assert.deepEqual(ids(filasRecorrido(lista, '')), ['008', '002'], 'un filtro vacio es sin filtro');
});

test('filasRecorrido: con 10 mil filas ordena sin perder ninguna', () => {
  const grande = Array.from({ length: 10_007 }, (_, i) => p(`[${String(i).padStart(5, '0')}]`, ESTADOS[i % ESTADOS.length], String(i)));
  const r = filasRecorrido(grande, null);
  assert.equal(r.length, grande.length);
  assert.equal(new Set(ids(r)).size, grande.length);
  const rango = (/** @type {{estado: string | null}} */ x) => ESTADOS.indexOf(/** @type {string} */ (x.estado));
  for (let i = 1; i < r.length; i += 1) assert.ok(rango(r[i - 1]) <= rango(r[i]), `fila ${i}`);
});

// ---------- el orden en la pagina ----------

/** @param {(o: any) => void} mutar @returns {any} */
const leer = (mutar) => { const o = JSON.parse(TEXTO); mutar(o); const r = leerMonitor(JSON.stringify(o)); assert.equal(r.ok, true); return /** @type {any} */ (r).monitor; };
/** Seis proyectos de recorrido como los de hoy: 008, 009 y 010 en curso; 002, 006 y 007 en pausa. @param {Record<string, string>} [estados] por id */
const hoy = (estados = {}) => leer((o) => {
  const base = o.proyectos.find((/** @type {any} */ x) => x.id === '009');
  o.proyectos.push({ ...base, id: '010', codigo: '[010]', titulo: 'Vigía inventado', fase: 'Arranque · fase A en construcción', siguiente: 'PR 1 de la fase A', dueno: 'Fábrica Vigía' });
  const porEstado = { '002': 'EN_PAUSA', '006': 'EN_PAUSA', '007': 'EN_PAUSA', '008': 'EN_CURSO', '009': 'EN_CURSO', '010': 'EN_CURSO', ...estados };
  for (const x of o.proyectos) if (porEstado[x.id] !== undefined) x.estado = porEstado[x.id];
});
/** @param {any} d @param {any} m @param {object} [extra] */
const pintar = (d, m, extra = {}) => pintarMonitor(d.doc, m, { filtro: null, cambios: [], programar: SIN_TEMPORIZADOR, ...extra });
/** @param {any} d @returns {string[]} los ids de las filas, de arriba abajo */
const orden = (d) => d.el('mv-filas').hijos.map((/** @type {any} */ li) => li.conClase('mv-ficha')[0].atributos['data-id']);

test('pagina: la lista del recorrido sale 008, 009, 010, 002, 006, 007 con los datos de hoy', () => {
  const d = crearDocMonitor();
  pintar(d, hoy());
  assert.deepEqual(orden(d), ['008', '009', '010', '002', '006', '007']);
});

test('pagina: monitor.json no cambia de orden: la lista leida conserva el orden de sus proyectos', () => {
  const m = hoy();
  const antes = m.proyectos.map((/** @type {any} */ x) => x.id);
  pintar(crearDocMonitor(), m);
  assert.deepEqual(m.proyectos.map((/** @type {any} */ x) => x.id), antes);
});

test('pagina: un proyecto que cambia de estado con la pagina abierta MUEVE su fila (el mismo nodo), sin duplicar ni recrear las demas', () => {
  const d = crearDocMonitor();
  pintar(d, hoy());
  const nodos = new Map(d.el('mv-filas').hijos.map((/** @type {any} */ li) => [li.conClase('mv-ficha')[0].atributos['data-id'], li]));
  pintar(d, hoy({ '002': 'EN_CURSO' }));
  assert.deepEqual(orden(d), ['002', '008', '009', '010', '006', '007']);
  assert.equal(d.el('mv-filas').hijos.length, 6, 'sin duplicados');
  for (const [id, li] of nodos) assert.equal(d.el('mv-filas').hijos.includes(li), true, `${id}: el mismo nodo sigue en la lista`);
  pintar(d, hoy({ '002': 'EN_CURSO', '010': 'CERRADO', '008': 'ESPERA' }));
  assert.deepEqual(orden(d), ['002', '009', '008', '006', '007', '010']);
  assert.equal(new Set(d.el('mv-filas').hijos).size, 6);
  pintar(d, hoy());
  assert.deepEqual(orden(d), ['008', '009', '010', '002', '006', '007'], 'y vuelve');
  assert.equal(d.el('mv-filas').hijos.length, 6);
  for (const [id, li] of nodos) assert.equal(d.el('mv-filas').hijos.includes(li), true, `${id}: sigue siendo el mismo nodo`);
});

test('pagina: repintar sin cambios no mueve ningun nodo (ni un insertBefore) y un cambio mueve solo lo que hace falta', () => {
  const d = crearDocMonitor();
  const lista = d.el('mv-filas');
  /** @type {any[]} */ const movidos = [];
  const original = lista.insertBefore.bind(lista);
  lista.insertBefore = (/** @type {any} */ h, /** @type {any} */ antes) => { if (lista.hijos.includes(h)) movidos.push(h); return original(h, antes); };
  pintar(d, hoy());
  movidos.length = 0;
  pintar(d, hoy());
  assert.equal(movidos.length, 0, 'sin cambios no se mueve nada');
  pintar(d, hoy({ '010': 'CERRADO' }));
  assert.deepEqual(orden(d), ['008', '009', '002', '006', '007', '010']);
  assert.ok(movidos.length <= 1, `se movieron ${movidos.length} nodos para subir uno`);
});

test('pagina: el cambio de estado no pierde el filtro: con el filtro puesto queda esa sola fila, en su lugar', () => {
  const d = crearDocMonitor();
  pintar(d, hoy(), { filtro: '010' });
  assert.deepEqual(orden(d), ['010']);
  pintar(d, hoy({ '010': 'EN_PAUSA' }), { filtro: '010' });
  assert.deepEqual(orden(d), ['010']);
  pintar(d, hoy({ '010': 'EN_PAUSA' }), { filtro: null });
  assert.deepEqual(orden(d), ['008', '009', '002', '006', '007', '010']);
});

test('pagina: el foco no se pierde cuando la fila enfocada se mueve (si el navegador lo suelta al mover el nodo, la pagina lo devuelve)', () => {
  const d = crearDocMonitor();
  pintar(d, hoy());
  const lista = d.el('mv-filas');
  const ficha = lista.hijos[3].conClase('mv-ficha')[0]; // 002, en pausa
  assert.equal(ficha.atributos['data-id'], '002');
  ficha.focus = () => { d.doc.activeElement = ficha; ficha.enfocado += 1; };
  d.doc.activeElement = ficha;
  // como Chromium: mover un nodo con insertBefore lo saca del documento un instante y el foco se va al body
  const original = lista.insertBefore.bind(lista);
  lista.insertBefore = (/** @type {any} */ h, /** @type {any} */ antes) => { const r = original(h, antes); if (h.conClase('mv-ficha').includes(d.doc.activeElement)) d.doc.activeElement = d.doc.body; return r; };
  pintar(d, hoy({ '002': 'EN_CURSO' }));
  assert.deepEqual(orden(d).slice(0, 2), ['002', '008']);
  assert.equal(d.doc.activeElement, ficha, 'el foco sigue en la ficha de 002');
});

test('pagina: al devolver el foco a la ficha movida lo hace con focus({ preventScroll: true }), una sola vez, para que la lista no salte de lugar', () => {
  const d = crearDocMonitor();
  pintar(d, hoy());
  const lista = d.el('mv-filas');
  const ficha = lista.hijos[3].conClase('mv-ficha')[0]; // 002
  /** @type {any[][]} */ const llamadas = [];
  ficha.focus = (/** @type {any[]} */ ...args) => { llamadas.push(args); d.doc.activeElement = ficha; };
  d.doc.activeElement = ficha;
  const original = lista.insertBefore.bind(lista);
  lista.insertBefore = (/** @type {any} */ h, /** @type {any} */ antes) => { const r = original(h, antes); if (h.conClase('mv-ficha').includes(d.doc.activeElement)) d.doc.activeElement = d.doc.body; return r; };
  pintar(d, hoy({ '002': 'EN_CURSO' }));
  assert.deepEqual(llamadas, [[{ preventScroll: true }]], 'un solo focus, con preventScroll');
  pintar(d, hoy({ '002': 'EN_CURSO' }));
  assert.equal(llamadas.length, 1, 'sin mover nada no se vuelve a llamar a focus');
});

test('pagina: si el foco estaba en otra parte (o en nada), la pagina no se lo quita ni se lo da a una ficha', () => {
  const d = crearDocMonitor();
  pintar(d, hoy());
  const otro = d.doc.createElement('button');
  d.doc.activeElement = otro;
  pintar(d, hoy({ '002': 'EN_CURSO' }));
  assert.equal(d.doc.activeElement, otro);
  d.doc.activeElement = null;
  pintar(d, hoy());
  assert.equal(d.doc.activeElement, null);
  assert.equal(d.el('mv-filas').hijos.every((/** @type {any} */ li) => li.conClase('mv-ficha')[0].enfocado === 0), true, 'nadie recibe foco sin haberlo tenido');
});

// ---------- el desplegable del panel ----------

test('panel: el desplegable de proyectos sigue en el orden de siempre (el de monitor.json, que va por codigo) y no se reordena por estado', () => {
  const d = crearDocMonitor();
  const m = hoy();
  pintarLateral(d.doc, m, null);
  const opciones = () => d.el('mv-filtro').hijos.map((/** @type {any} */ o) => o.atributos.value);
  const inicial = opciones();
  const conCodigo = m.proyectos.filter((/** @type {any} */ x) => x.codigo !== '');
  const sinCodigo = m.proyectos.filter((/** @type {any} */ x) => x.codigo === '');
  assert.deepEqual(inicial, [...conCodigo, ...sinCodigo].map((/** @type {any} */ x) => x.id), 'como siempre: primero los de codigo, en el orden de monitor.json, y despues los demas');
  assert.deepEqual(inicial.filter((id) => /^\d{3}$/.test(id)), ['002', '006', '007', '008', '009', '010'], 'por codigo ascendente');
  pintarLateral(d.doc, hoy({ '002': 'EN_CURSO', '010': 'CERRADO' }), null);
  assert.deepEqual(opciones(), inicial, 'un cambio de estado no reordena el desplegable');
});

// ---------- ordenarHijos ----------

/** Todas las permutaciones de una lista. @template T @param {T[]} xs @returns {T[][]} */
const permutaciones = (xs) => (xs.length <= 1 ? [xs] : xs.flatMap((x, i) => permutaciones([...xs.slice(0, i), ...xs.slice(i + 1)]).map((r) => [x, ...r])));

test('ordenarHijos: con cualquier orden de partida deja los hijos en el orden pedido, sin duplicar ni recrear, y mueve solo lo que hace falta', () => {
  const d = crearDocMonitor();
  const nodos = ['a', 'b', 'c', 'd', 'e', 'f'].map((t) => { const n = d.doc.createElement('li'); n.textContent = t; return n; });
  let probadas = 0;
  for (const partida of permutaciones(nodos)) {
    const lista = d.doc.createElement('ul');
    for (const n of partida) lista.appendChild(n);
    const movidos = ordenarHijos(lista, nodos);
    assert.deepEqual(lista.children.map((/** @type {any} */ n) => n.textContent), ['a', 'b', 'c', 'd', 'e', 'f']);
    assert.equal(new Set(lista.children).size, nodos.length);
    assert.equal(movidos.length, nodos.length - largoCreciente(partida.map((n) => nodos.indexOf(n))), 'se mueve lo minimo');
    probadas += 1;
  }
  assert.equal(probadas, 720);
  const lista = d.doc.createElement('ul');
  assert.deepEqual(ordenarHijos(lista, []), [], 'sin nodos no hace nada');
});

/** Largo del subconjunto creciente mas largo (por fuerza bruta, para comparar). @param {number[]} xs @returns {number} */
function largoCreciente(xs) {
  let mejor = 0;
  for (let mascara = 0; mascara < 2 ** xs.length; mascara += 1) {
    const elegidos = xs.filter((_, i) => (mascara >> i) & 1);
    if (elegidos.every((x, i) => i === 0 || elegidos[i - 1] < x)) mejor = Math.max(mejor, elegidos.length);
  }
  return mejor;
}
