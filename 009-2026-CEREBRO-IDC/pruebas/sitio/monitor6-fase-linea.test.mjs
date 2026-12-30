// @ts-check
/**
 * Linea «Fase» (orden 30-12-C) en la fila del recorrido y en el panel lateral del Mapa vivo.
 *  - Con `fase` y una etapa CON dato: la linea «Fase» sale como par propio (fila) y como fila del detalle (panel), junto a Dueño y Siguiente.
 *    Orden de la fila: Etapa, Ahora, Fase, Dueño, Siguiente (la fase describe el momento del proyecto, igual que Etapa y Ahora; despues, quien lo lleva y lo que viene).
 *    Orden del panel: lo de siempre y, al final, Fase, Dueño, Siguiente.
 *  - Con etapa SIN_DATO manda la sustitucion de siempre («SIN DATO» por la fase) y NO hay linea «Fase» repetida.
 *  - Con `fase` null no hay linea ni etiqueta vacia. La fase nunca se pierde ni se repite: sale una sola vez en la fila y una sola en el panel.
 *  - Todo entra por textContent; repintar no acumula nodos; la pastilla del tablero (alto fijo) no recibe lineas.
 * Datos inventados: el monitor sale del fixture ficticio, cambiado en memoria (no depende de eventos concretos).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { leerMonitor, nodoEtapa, faseConEtapa, faseSinEtapa } from '../../sitio/app/monitor-modelo.mjs';
import { pintarMonitor } from '../../sitio/app/monitor-pintar.mjs';
import { pintarLateral } from '../../sitio/app/monitor-lateral.mjs';
import { crearDocMonitor } from './monitor-doc.mjs';

const TEXTO = readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
const SIN_TEMPORIZADOR = (/** @type {() => void} */ _fn, /** @type {number} */ _ms) => () => {};
const DUENO = 'Fábrica Cerebro';
const FASE = 'Arranque · fase F en construcción';
const OTRA_FASE = 'Fase B';
const SIGUIENTE = 'PR 9999 de la fase F';
const SIN_ETAPA = Object.freeze({ valor: null, origen: 'sin_dato', hace_min: null });
const CON_ETAPA = Object.freeze({ valor: 'INTEGRA', origen: 'dato', hace_min: 5 });
const ORDEN_COMPLETO = Object.freeze(['Etapa', 'Ahora', 'Fase', 'Dueño', 'Siguiente']);

/** La fila 009 con los campos cambiados. @param {Record<string, unknown>} campos @param {(p: any) => void} [mas] @returns {any} */
const con009 = (campos, mas) => {
  const o = JSON.parse(TEXTO);
  const p = o.proyectos.find((/** @type {any} */ x) => x.id === '009');
  Object.assign(p, campos);
  mas?.(p);
  const r = leerMonitor(JSON.stringify(o));
  assert.equal(r.ok, true);
  return /** @type {any} */ (r).monitor;
};
/** @param {any} d @param {any} m @param {object} [extra] */
const pintar = (d, m, extra = {}) => pintarMonitor(d.doc, m, { filtro: null, cambios: [], programar: SIN_TEMPORIZADOR, ...extra });
/** @param {any} d @param {string} id */
const fila = (d, id) => d.el('mv-filas').hijos.find((/** @type {any} */ li) => li.conClase('mv-ficha')[0]?.atributos['data-id'] === id);
/** @param {any} d @param {string} id */
const pastilla = (d, id) => d.el('mv-bandas').conClase('mv-pastilla').find((/** @type {any} */ b) => b.atributos['data-id'] === id);
/** @param {any} f @returns {Record<string, string>} */
const paresDeFila = (f) => Object.fromEntries(f.conClase('mv-ahora')[0].hijos.map((/** @type {any} */ par) => [par.hijos[0].textContent, par.hijos[1].textContent]));
/** @param {any} d @returns {Record<string, string>} */
const detalle = (d) => Object.fromEntries(d.el('mv-detalle').hijos.map((/** @type {any} */ f) => [f.hijos[0].textContent, f.hijos[1].textContent]));
/** Cuantas veces sale un texto en todo lo que se ve de una fila. @param {any} nodo @param {string} t */
const veces = (nodo, t) => nodo.todoElTexto().split(t).length - 1;

// ---------- modelo ----------

test('faseConEtapa: la fase solo cuando hay etapa con dato; faseSinEtapa, solo cuando no la hay; nunca las dos', () => {
  const casos = /** @type {const} */ ([
    [{ fase: FASE, etapa: { valor: 'PLAN', origen: 'dato' } }, FASE, null],
    [{ fase: FASE, etapa: { valor: 'PLAN', origen: 'inferido' } }, FASE, null],
    [{ fase: FASE, etapa: { valor: null, origen: 'sin_dato' } }, null, FASE],
    [{ fase: FASE, etapa: { valor: 'PLAN', origen: 'sin_dato' } }, null, FASE],
    [{ fase: null, etapa: { valor: 'PLAN', origen: 'dato' } }, null, null],
    [{ fase: null, etapa: { valor: null, origen: 'sin_dato' } }, null, null],
  ]);
  for (const [p, con, sin] of casos) {
    assert.equal(faseConEtapa(p), con, JSON.stringify(p));
    assert.equal(faseSinEtapa(p), sin, JSON.stringify(p));
  }
});

test('nodoEtapa no cambia con la linea Fase: una fila con fase y etapa con dato sigue con ficha y su columna', () => {
  const p = con009({ fase: FASE, etapa: CON_ETAPA }).proyectos.find((/** @type {any} */ x) => x.id === '009');
  assert.deepEqual(nodoEtapa(p), { clase: 'dato', columna: 3, ficha: true, tenue: false });
  const sin = con009({ fase: FASE, etapa: SIN_ETAPA }).proyectos.find((/** @type {any} */ x) => x.id === '009');
  assert.deepEqual(nodoEtapa(sin), { clase: 'sin_dato', columna: -1, ficha: false, tenue: false });
});

// ---------- fila del recorrido ----------

test('fila: con fase y etapa con dato sale la linea «Fase», en el orden Etapa, Ahora, Fase, Dueño, Siguiente', () => {
  const d = crearDocMonitor();
  pintar(d, con009({ dueno: DUENO, fase: FASE, siguiente: SIGUIENTE, etapa: CON_ETAPA }));
  const f = fila(d, '009');
  assert.deepEqual(Object.keys(paresDeFila(f)), ORDEN_COMPLETO);
  assert.equal(paresDeFila(f).Fase, FASE);
  assert.equal(paresDeFila(f).Etapa, 'INTEGRA · hace 5 min', 'la etapa manda y se pinta como siempre');
  assert.equal(f.conClase('mv-pil').length, 1, 'con ficha en el riel');
  assert.equal(veces(f, FASE), 1, 'la fase sale una sola vez');
});

test('fila: con fase y etapa con dato pero sin dueño ni siguiente, la linea Fase sale sola, detras de Ahora', () => {
  const d = crearDocMonitor();
  pintar(d, con009({ dueno: null, fase: FASE, siguiente: null, etapa: CON_ETAPA }));
  assert.deepEqual(Object.keys(paresDeFila(fila(d, '009'))), ['Etapa', 'Ahora', 'Fase']);
});

test('fila: con fase y etapa SIN_DATO la fase sustituye a «SIN DATO» y NO se repite en una linea «Fase»', () => {
  const d = crearDocMonitor();
  pintar(d, con009({ dueno: DUENO, fase: FASE, siguiente: SIGUIENTE, etapa: SIN_ETAPA }, (p) => { p.ahora = null; }));
  const f = fila(d, '009');
  assert.deepEqual(Object.keys(paresDeFila(f)), ['Etapa', 'Ahora', 'Dueño', 'Siguiente']);
  assert.equal(paresDeFila(f).Etapa, FASE);
  assert.equal(veces(f, FASE), 1, 'la fase sale una sola vez, en lugar de «SIN DATO»');
  assert.doesNotMatch(f.todoElTexto(), /SIN DATO/);
  assert.equal(f.conClase('mv-pil').length, 0, 'sin ficha en el riel');
});

test('fila: con fase null no hay linea «Fase» ni etiqueta vacia, con etapa con dato y sin ella', () => {
  for (const etapa of [CON_ETAPA, SIN_ETAPA]) {
    const d = crearDocMonitor();
    pintar(d, con009({ dueno: DUENO, fase: null, siguiente: SIGUIENTE, etapa }));
    const f = fila(d, '009');
    assert.equal('Fase' in paresDeFila(f), false, JSON.stringify(etapa));
    assert.doesNotMatch(f.todoElTexto(), /\bFase\b|\bnull\b|\bundefined\b/);
    for (const par of f.conClase('mv-ahora')[0].hijos) assert.notEqual(par.hijos[1].textContent.trim(), '', 'ninguna etiqueta sin valor');
  }
});

test('fila: en pausa o cerrada la linea Fase se muestra igual que Dueño y Siguiente; sin etapa con dato queda la sustitucion de siempre', () => {
  for (const estado of ['EN_PAUSA', 'CERRADO']) {
    const d = crearDocMonitor();
    pintar(d, con009({ estado, dueno: DUENO, fase: FASE, siguiente: SIGUIENTE, etapa: CON_ETAPA }));
    const f = fila(d, '009');
    assert.equal(f.classes.has('mv-tenue'), true, estado);
    assert.deepEqual(Object.keys(paresDeFila(f)), ORDEN_COMPLETO, estado);
    assert.equal(paresDeFila(f).Fase, FASE, estado);
    assert.equal(paresDeFila(f).Etapa, 'SIN DATO', `${estado}: una fila tenue no tiene ficha, dice lo de siempre`);
    assert.equal(veces(f, FASE), 1, `${estado}: la fase no se pierde ni se repite`);
    const g = crearDocMonitor();
    pintar(g, con009({ estado, dueno: DUENO, fase: FASE, siguiente: SIGUIENTE, etapa: SIN_ETAPA }));
    assert.deepEqual(Object.keys(paresDeFila(fila(g, '009'))), ['Etapa', 'Ahora', 'Dueño', 'Siguiente'], estado);
    assert.equal(paresDeFila(fila(g, '009')).Etapa, FASE, estado);
  }
});

test('fila: repintar lo mismo no acumula nodos ni oyentes; la linea Fase sigue al dato en la MISMA fila y se va cuando la fase vuelve a null', () => {
  const d = crearDocMonitor();
  pintar(d, con009({ fase: FASE, dueno: DUENO, siguiente: SIGUIENTE, etapa: CON_ETAPA }));
  const f = fila(d, '009');
  const dl = f.conClase('mv-ahora')[0];
  const oyentes = () => JSON.stringify([f, ...f.conClase('mv-ficha'), dl].map((x) => Object.keys(x.oyentes).map((k) => x.oyentes[k].length)));
  const antes = [dl.hijos.length, oyentes(), d.el('mv-filas').hijos.length];
  for (let i = 0; i < 3; i += 1) pintar(d, con009({ fase: FASE, dueno: DUENO, siguiente: SIGUIENTE, etapa: CON_ETAPA }));
  assert.deepEqual([dl.hijos.length, oyentes(), d.el('mv-filas').hijos.length], antes);
  assert.equal(fila(d, '009'), f, 'la fila no se recrea');
  pintar(d, con009({ fase: OTRA_FASE, dueno: DUENO, siguiente: SIGUIENTE, etapa: CON_ETAPA }));
  assert.equal(paresDeFila(f).Fase, OTRA_FASE);
  assert.equal(dl.hijos.length, 5);
  pintar(d, con009({ fase: null, dueno: DUENO, siguiente: SIGUIENTE, etapa: CON_ETAPA }));
  assert.deepEqual(Object.keys(paresDeFila(f)), ['Etapa', 'Ahora', 'Dueño', 'Siguiente'], 'con null se quita la linea');
  pintar(d, con009({ fase: FASE, dueno: DUENO, siguiente: SIGUIENTE, etapa: CON_ETAPA }));
  assert.deepEqual(Object.keys(paresDeFila(f)), ORDEN_COMPLETO, 'y vuelve en su lugar');
  assert.equal(dl.hijos.length, 5);
});

test('fila: cuando la etapa se va, la linea Fase pasa a ocupar el lugar de «SIN DATO» (una sola vez) y cuando vuelve, la linea reaparece', () => {
  const d = crearDocMonitor();
  pintar(d, con009({ fase: FASE, etapa: CON_ETAPA, dueno: null, siguiente: null }));
  const f = fila(d, '009');
  assert.deepEqual(Object.keys(paresDeFila(f)), ['Etapa', 'Ahora', 'Fase']);
  pintar(d, con009({ fase: FASE, etapa: SIN_ETAPA, dueno: null, siguiente: null }));
  assert.deepEqual(Object.keys(paresDeFila(f)), ['Etapa', 'Ahora']);
  assert.equal(paresDeFila(f).Etapa, FASE);
  assert.equal(veces(f, FASE), 1);
  pintar(d, con009({ fase: FASE, etapa: CON_ETAPA, dueno: null, siguiente: null }));
  assert.deepEqual(Object.keys(paresDeFila(f)), ['Etapa', 'Ahora', 'Fase']);
  assert.equal(veces(f, FASE), 1);
});

// ---------- panel lateral ----------

test('panel: con fase y etapa con dato sale la fila «Fase», antes de Dueño y Siguiente y con la etapa de siempre', () => {
  const d = crearDocMonitor();
  pintarLateral(d.doc, con009({ dueno: DUENO, fase: FASE, siguiente: SIGUIENTE, etapa: CON_ETAPA }), '009');
  const claves = Object.keys(detalle(d));
  assert.deepEqual(claves.slice(-3), ['Fase', 'Dueño', 'Siguiente']);
  assert.equal(detalle(d).Fase, FASE);
  assert.match(detalle(d).Etapa, /^INTEGRA · hace 5 min$/);
  assert.equal(veces(d.el('mv-detalle'), FASE), 1);
});

test('panel: con fase y etapa SIN_DATO la fase sustituye a «SIN DATO» y NO hay fila «Fase»', () => {
  const d = crearDocMonitor();
  pintarLateral(d.doc, con009({ dueno: DUENO, fase: FASE, siguiente: SIGUIENTE, etapa: SIN_ETAPA }), '009');
  assert.equal('Fase' in detalle(d), false);
  assert.equal(detalle(d).Etapa, FASE);
  assert.equal(veces(d.el('mv-detalle'), FASE), 1);
});

test('panel: con fase null no hay fila «Fase» ni valor vacio; en pausa o cerrada con etapa con dato la fila se muestra', () => {
  const d = crearDocMonitor();
  pintarLateral(d.doc, con009({ fase: null, etapa: CON_ETAPA }), '009');
  assert.equal('Fase' in detalle(d), false);
  for (const f of d.el('mv-detalle').hijos) assert.notEqual(f.hijos[1].textContent.trim(), '', f.hijos[0].textContent);
  for (const estado of ['EN_PAUSA', 'CERRADO']) {
    pintarLateral(d.doc, con009({ estado, fase: FASE, etapa: CON_ETAPA }), '009');
    assert.equal(detalle(d).Fase, FASE, estado);
    assert.equal(veces(d.el('mv-detalle'), FASE), 1, estado);
  }
});

test('panel: el detalle se repinta cuando cambia solo la fase y la fila no se acumula al repintar lo mismo', () => {
  const d = crearDocMonitor();
  pintarLateral(d.doc, con009({ fase: FASE, etapa: CON_ETAPA }), '009');
  const n = d.el('mv-detalle').hijos.length;
  pintarLateral(d.doc, con009({ fase: FASE, etapa: CON_ETAPA }), '009');
  assert.equal(d.el('mv-detalle').hijos.length, n);
  pintarLateral(d.doc, con009({ fase: OTRA_FASE, etapa: CON_ETAPA }), '009');
  assert.equal(detalle(d).Fase, OTRA_FASE);
  pintarLateral(d.doc, con009({ fase: null, etapa: CON_ETAPA }), '009');
  assert.equal('Fase' in detalle(d), false, 'null quita la fila');
  assert.equal(d.el('mv-detalle').hijos.length, n - 1);
  pintarLateral(d.doc, con009({ fase: FASE, etapa: SIN_ETAPA }), '009');
  assert.equal('Fase' in detalle(d), false);
  assert.equal(detalle(d).Etapa, FASE);
});

// ---------- seguridad y pastilla ----------

test('un valor hostil en fase con etapa con dato no se pinta ni rompe (la forma cerrada lo deja null) y el documento falso lanza ante innerHTML', () => {
  const d = crearDocMonitor();
  const m = con009({ fase: '<script>1</script>', etapa: CON_ETAPA });
  assert.doesNotThrow(() => pintar(d, m));
  assert.doesNotThrow(() => pintarLateral(d.doc, m, '009'));
  assert.doesNotMatch(d.escrituras.join('\n'), /<script|onclick/);
  assert.equal('Fase' in paresDeFila(fila(d, '009')), false);
  assert.equal('Fase' in detalle(d), false);
});

test('la linea Fase entra al DOM solo por textContent (nunca por un sumidero de HTML)', () => {
  const d = crearDocMonitor();
  pintar(d, con009({ fase: FASE, etapa: CON_ETAPA }));
  pintarLateral(d.doc, con009({ fase: FASE, etapa: CON_ETAPA }), '009');
  assert.ok(d.escrituras.includes(FASE), 'el texto se escribio por textContent');
  assert.equal(d.escrituras.filter((t) => t === FASE).length >= 2, true, 'en la fila y en el panel');
});

test('la pastilla del tablero (alto fijo) no recibe la linea Fase y «actualizado —» sigue sin pintarse con fecha vacia', () => {
  const d = crearDocMonitor();
  const m = con009({ dueno: DUENO, fase: FASE, siguiente: SIGUIENTE, fecha: '', etapa: CON_ETAPA });
  pintar(d, m);
  pintarLateral(d.doc, m, '009');
  const p = pastilla(d, '009');
  assert.doesNotMatch(p.todoElTexto(), /Fase|fase|Dueño|Siguiente|Fábrica|PR 9999/);
  assert.equal(p.conClase('mv-pf').length, 0);
  for (const t of [p.todoElTexto(), d.el('mv-filas').todoElTexto(), d.el('mv-detalle').todoElTexto()]) assert.doesNotMatch(t, /actualizado/i);
});
