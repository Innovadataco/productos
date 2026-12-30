// @ts-check
/**
 * monitor-6 en la pagina: cada fila de proyecto trae `dueno`, `fase` y `siguiente` (forma cerrada, ya validada por el recolector).
 *  - La FILA del recorrido y el PANEL lateral pintan «Dueño» y «Siguiente» cuando no son null; si son null NO pintan la linea (ni etiqueta vacia).
 *  - Con la etapa SIN_DATO y `fase` presente, la fila y el panel muestran la fase en lugar de «SIN DATO», SIN ficha en el riel (`nodoEtapa` no cambia).
 *    Con etapa con dato manda la etapa y la fase no la sustituye: sale en su propia linea «Fase» (orden 30-12-C; esa linea se prueba a fondo en monitor6-fase-linea.test.mjs).
 *  - Todo entra al DOM con textContent (el documento falso lanza ante innerHTML) y la pagina vuelve a validar la forma: un valor fuera de ella queda null.
 * Datos inventados: el monitor sale del fixture ficticio, cambiado en memoria.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { leerMonitor, nodoEtapa } from '../../sitio/app/monitor-modelo.mjs';
import { pintarMonitor } from '../../sitio/app/monitor-pintar.mjs';
import { pintarLateral } from '../../sitio/app/monitor-lateral.mjs';
import { crearDocMonitor } from './monitor-doc.mjs';

const TEXTO = readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
const SIN_TEMPORIZADOR = (/** @type {() => void} */ _fn, /** @type {number} */ _ms) => () => {};
const DUENO = 'Fábrica Vigía';
const FASE = 'Arranque · fase A en construcción';
const SIGUIENTE = 'PR 1 de la fase A';
const FASE_LARGA = 'Arranque · fase F en construcción';
const SIGUIENTE_LARGO = 'PR 9999 de la fase F';
const LARGO_ENORME = 4093;
const SIN_ETAPA = Object.freeze({ valor: null, origen: 'sin_dato', hace_min: null });

/** @param {(o: any) => void} [mutar] @returns {any} */
const leer = (mutar) => { const o = JSON.parse(TEXTO); mutar?.(o); const r = leerMonitor(JSON.stringify(o)); assert.equal(r.ok, true); return /** @type {any} */ (r).monitor; };
/** La fila 009 con los tres campos nuevos cambiados. @param {Record<string, unknown>} campos @param {(p: any) => void} [mas] */
const con009 = (campos, mas) => leer((o) => { const p = o.proyectos.find((/** @type {any} */ x) => x.id === '009'); Object.assign(p, campos); mas?.(p); });
/** @param {any} d @param {any} m @param {object} [extra] */
const pintar = (d, m, extra = {}) => pintarMonitor(d.doc, m, { filtro: null, cambios: [], programar: SIN_TEMPORIZADOR, ...extra });
/** @param {any} d @param {string} id */
const fila = (d, id) => d.el('mv-filas').hijos.find((/** @type {any} */ li) => li.conClase('mv-ficha')[0]?.atributos['data-id'] === id);
/** @param {any} d @param {string} id */
const pastilla = (d, id) => d.el('mv-bandas').conClase('mv-pastilla').find((/** @type {any} */ b) => b.atributos['data-id'] === id);
/** Pares dt/dd de la lista de la fila. @param {any} f @returns {Record<string, string>} */
const paresDeFila = (f) => Object.fromEntries(f.conClase('mv-ahora')[0].hijos.map((/** @type {any} */ par) => [par.hijos[0].textContent, par.hijos[1].textContent]));
/** Filas del detalle del panel. @param {any} d @returns {Record<string, string>} */
const detalle = (d) => Object.fromEntries(d.el('mv-detalle').hijos.map((/** @type {any} */ f) => [f.hijos[0].textContent, f.hijos[1].textContent]));

// ---------- lectura (modelo) ----------

test('leerMonitor: dueno, fase y siguiente de cada fila llegan tal cual cuando son de la forma cerrada', () => {
  const m = con009({ dueno: DUENO, fase: FASE, siguiente: SIGUIENTE });
  const p = m.proyectos.find((/** @type {any} */ x) => x.id === '009');
  assert.deepEqual([p.dueno, p.fase, p.siguiente], [DUENO, FASE, SIGUIENTE]);
  const largos = con009({ fase: FASE_LARGA, siguiente: SIGUIENTE_LARGO }).proyectos.find((/** @type {any} */ x) => x.id === '009');
  assert.deepEqual([largos.fase, largos.siguiente], [FASE_LARGA, SIGUIENTE_LARGO]);
});

test('leerMonitor: null y ausentes quedan null (sin «undefined» ni texto vacio)', () => {
  const m = con009({ dueno: null, fase: null, siguiente: null });
  const p = m.proyectos.find((/** @type {any} */ x) => x.id === '009');
  assert.deepEqual([p.dueno, p.fase, p.siguiente], [null, null, null]);
  const sin = leer((o) => { for (const x of o.proyectos) { delete x.dueno; delete x.fase; delete x.siguiente; } });
  for (const x of sin.proyectos) assert.deepEqual([x.dueno, x.fase, x.siguiente], [null, null, null], x.id);
});

test('leerMonitor: la pagina vuelve a exigir la forma cerrada: un valor fuera de ella, de otro tipo o hostil queda null', () => {
  const hostiles = [
    '<img src=x onerror=alert(1)>', 'Fase Z', 'Fase A en construcción por alguien', 'Arranque\nFase A', 'fase a', ' Fase A', 'Fase A ', 'PR 0', 'PR 10000',
    'PR 1 de la fase G', '', ' ', 7, true, {}, ['Fase A'], 'x'.repeat(LARGO_ENORME),
  ];
  for (const valor of hostiles) {
    const p = con009({ dueno: valor, fase: valor, siguiente: valor }).proyectos.find((/** @type {any} */ x) => x.id === '009');
    assert.deepEqual([p.dueno, p.fase, p.siguiente], [null, null, null], JSON.stringify(valor).slice(0, 40));
  }
  const ajeno = con009({ dueno: 'Fábrica Inventada' }).proyectos.find((/** @type {any} */ x) => x.id === '009');
  assert.equal(ajeno.dueno, null, 'un dueño fuera de la lista cerrada no se pinta');
  const cruzado = con009({ fase: SIGUIENTE, siguiente: FASE }).proyectos.find((/** @type {any} */ x) => x.id === '009');
  assert.deepEqual([cruzado.fase, cruzado.siguiente], [null, null], 'cada campo con su propia forma');
});

// ---------- fila del recorrido ----------

test('fila: pinta «Dueño» y «Siguiente» con su texto cuando no son null, junto a Etapa y Ahora', () => {
  const d = crearDocMonitor();
  pintar(d, con009({ dueno: DUENO, fase: null, siguiente: SIGUIENTE })); // sin fase: aqui solo se mira Dueño y Siguiente (la linea «Fase» tiene su archivo: monitor6-fase-linea.test.mjs)
  const f = fila(d, '009');
  assert.deepEqual(Object.keys(paresDeFila(f)), ['Etapa', 'Ahora', 'Dueño', 'Siguiente']);
  assert.equal(paresDeFila(f).Dueño, DUENO);
  assert.equal(paresDeFila(f).Siguiente, SIGUIENTE);
});

test('fila: con dueno o siguiente null NO pinta la linea (ni etiqueta vacia), cada una por separado', () => {
  for (const [campos, esperadas] of /** @type {const} */ ([
    [{ dueno: null, siguiente: SIGUIENTE }, ['Etapa', 'Ahora', 'Siguiente']],
    [{ dueno: DUENO, siguiente: null }, ['Etapa', 'Ahora', 'Dueño']],
    [{ dueno: null, siguiente: null }, ['Etapa', 'Ahora']],
  ])) {
    const d = crearDocMonitor();
    pintar(d, con009({ ...campos, fase: null })); // la fase del fixture saldria como linea «Fase» (monitor6-fase-linea.test.mjs); aqui se aisla Dueño y Siguiente
    const f = fila(d, '009');
    assert.deepEqual(Object.keys(paresDeFila(f)), esperadas, JSON.stringify(campos));
    for (const par of f.conClase('mv-ahora')[0].hijos) assert.notEqual(par.hijos[1].textContent.trim(), '', 'ninguna etiqueta sin valor');
    assert.doesNotMatch(f.todoElTexto(), /\bnull\b|\bundefined\b/);
  }
});

test('fila: las lineas aparecen y desaparecen en la MISMA fila al repintar, sin repetirse', () => {
  const d = crearDocMonitor();
  pintar(d, con009({ dueno: null, siguiente: null, fase: null }));
  const inicial = fila(d, '009');
  assert.deepEqual(Object.keys(paresDeFila(inicial)), ['Etapa', 'Ahora']);
  pintar(d, con009({ dueno: DUENO, siguiente: SIGUIENTE, fase: null }));
  assert.equal(fila(d, '009'), inicial, 'la fila no se recrea');
  assert.deepEqual(Object.keys(paresDeFila(inicial)), ['Etapa', 'Ahora', 'Dueño', 'Siguiente']);
  pintar(d, con009({ dueno: DUENO, siguiente: SIGUIENTE, fase: null }));
  assert.equal(inicial.conClase('mv-ahora')[0].hijos.length, 4, 'repintar lo mismo no duplica');
  pintar(d, con009({ dueno: 'Fábrica Cerebro', siguiente: null, fase: null }));
  assert.deepEqual(paresDeFila(inicial), { ...paresDeFila(inicial), Dueño: 'Fábrica Cerebro' });
  assert.deepEqual(Object.keys(paresDeFila(inicial)), ['Etapa', 'Ahora', 'Dueño']);
  pintar(d, con009({ dueno: null, siguiente: null, fase: null }));
  assert.deepEqual(Object.keys(paresDeFila(inicial)), ['Etapa', 'Ahora']);
});

test('fila: una fila en pausa o cerrada (tenue) sigue mostrando su dueño y su siguiente', () => {
  const d = crearDocMonitor();
  pintar(d, con009({ dueno: DUENO, siguiente: SIGUIENTE, estado: 'EN_PAUSA' }));
  const f = fila(d, '009');
  assert.equal(f.classes.has('mv-tenue'), true);
  assert.equal(paresDeFila(f).Dueño, DUENO);
  assert.equal(paresDeFila(f).Siguiente, SIGUIENTE);
});

// ---------- fase en lugar de SIN DATO ----------

test('fila: con etapa SIN_DATO y fase, la Etapa dice la fase en lugar de «SIN DATO», sin ficha ni linea rellena en el riel', () => {
  const d = crearDocMonitor();
  pintar(d, con009({ dueno: DUENO, fase: FASE, siguiente: SIGUIENTE, etapa: SIN_ETAPA }, (p) => { p.ahora = null; }));
  const f = fila(d, '009');
  assert.equal(paresDeFila(f).Etapa, FASE);
  assert.doesNotMatch(f.todoElTexto(), /SIN DATO/, 'en ninguna parte de la fila queda «SIN DATO»');
  assert.equal(f.conClase('mv-pil').length, 0, 'la fase no es una etapa del riel: sin ficha');
  assert.equal([...f.conClase('mv-relleno')[0].classes].some((c) => c.startsWith('mv-lleno-')), false, 'sin posicion inventada');
  assert.equal(f.conClase('mv-sd')[0].classes.has('oculto'), true);
});

test('fila: con etapa SIN_DATO y SIN fase sigue diciendo «SIN DATO», con la etiqueta visible en el riel', () => {
  const d = crearDocMonitor();
  pintar(d, con009({ fase: null, etapa: SIN_ETAPA }));
  const f = fila(d, '009');
  assert.equal(paresDeFila(f).Etapa, 'SIN DATO');
  assert.equal(f.conClase('mv-sd')[0].textContent, 'SIN DATO');
  assert.equal(f.conClase('mv-sd')[0].classes.has('oculto'), false);
});

test('fila: con etapa con dato manda la etapa como siempre y la fase NO la sustituye: sale en su propia linea «Fase» (orden 30-12-C), una sola vez', () => {
  const d = crearDocMonitor();
  pintar(d, con009({ fase: FASE, siguiente: null, dueno: null }));
  const f = fila(d, '009');
  assert.match(paresDeFila(f).Etapa, /^REVISIÓN · inferido · hace 12 min$/);
  assert.equal(f.conClase('mv-pil').length, 1, 'con ficha');
  assert.equal(paresDeFila(f).Fase, FASE, 'la fase va en su linea, no en lugar de la etapa');
  assert.equal(f.todoElTexto().split(FASE).length - 1, 1, 'una sola vez');
});

test('fila: una fila en pausa CON etapa con dato y fase se pinta como siempre (la fase no sustituye a una etapa que existe), con su linea «Fase» y su dueño', () => {
  const d = crearDocMonitor();
  pintar(d, con009({ estado: 'EN_PAUSA', fase: FASE, dueno: DUENO, etapa: { valor: 'INTEGRA', origen: 'dato', hace_min: 5 } }));
  const f = fila(d, '009');
  assert.equal(f.classes.has('mv-tenue'), true);
  assert.equal(paresDeFila(f).Etapa, 'SIN DATO', 'una fila tenue no tiene ficha: dice lo de siempre');
  assert.equal(paresDeFila(f).Fase, FASE, 'la fase no se pierde: sale en su linea');
  assert.equal(f.todoElTexto().split(FASE).length - 1, 1);
  assert.equal(f.conClase('mv-sd')[0].textContent, 'SIN DATO');
  assert.equal(paresDeFila(f).Dueño, DUENO);
});

test('fila: al llegar y al irse la etapa, la fase aparece y desaparece en la misma fila', () => {
  const d = crearDocMonitor();
  pintar(d, con009({ fase: FASE, etapa: SIN_ETAPA }));
  const f = fila(d, '009');
  assert.equal(paresDeFila(f).Etapa, FASE);
  pintar(d, con009({ fase: FASE, etapa: { valor: 'INTEGRA', origen: 'dato', hace_min: 5 } }));
  assert.equal(fila(d, '009'), f);
  assert.equal(paresDeFila(f).Etapa, 'INTEGRA · hace 5 min');
  assert.equal(f.conClase('mv-pil').length, 1);
  pintar(d, con009({ fase: null, etapa: SIN_ETAPA }));
  assert.equal(paresDeFila(f).Etapa, 'SIN DATO');
  assert.equal(f.conClase('mv-pil').length, 0);
});

test('nodoEtapa: una fila con fase y etapa SIN_DATO sigue SIN ficha ni columna (la fase no mueve el riel)', () => {
  const p = con009({ fase: FASE, etapa: SIN_ETAPA }).proyectos.find((/** @type {any} */ x) => x.id === '009');
  assert.deepEqual(nodoEtapa(p), { clase: 'sin_dato', columna: -1, ficha: false, tenue: false });
  const tenue = con009({ fase: FASE, etapa: SIN_ETAPA, estado: 'CERRADO' }).proyectos.find((/** @type {any} */ x) => x.id === '009');
  assert.deepEqual(nodoEtapa(tenue), { clase: 'sin_dato', columna: -1, ficha: false, tenue: true });
});

// ---------- panel lateral ----------

test('panel: pinta «Dueño» y «Siguiente» cuando no son null y no pinta la fila cuando lo son', () => {
  const d = crearDocMonitor();
  pintarLateral(d.doc, con009({ dueno: DUENO, siguiente: SIGUIENTE }), '009');
  assert.equal(detalle(d).Dueño, DUENO);
  assert.equal(detalle(d).Siguiente, SIGUIENTE);
  pintarLateral(d.doc, con009({ dueno: null, siguiente: SIGUIENTE }), '009');
  assert.equal('Dueño' in detalle(d), false);
  assert.equal(detalle(d).Siguiente, SIGUIENTE);
  pintarLateral(d.doc, con009({ dueno: DUENO, siguiente: null }), '009');
  assert.equal(detalle(d).Dueño, DUENO);
  assert.equal('Siguiente' in detalle(d), false);
  pintarLateral(d.doc, con009({ dueno: null, siguiente: null }), '009');
  assert.equal('Dueño' in detalle(d) || 'Siguiente' in detalle(d), false);
  assert.doesNotMatch(d.el('mv-detalle').todoElTexto(), /Dueño|Siguiente|\bnull\b|\bundefined\b/);
  for (const f of d.el('mv-detalle').hijos) assert.notEqual(f.hijos[1].textContent.trim(), '', f.hijos[0].textContent);
});

test('panel: con etapa SIN_DATO y fase, la fila Etapa dice la fase; sin fase, «SIN DATO»; con etapa con dato, la etapa', () => {
  const d = crearDocMonitor();
  pintarLateral(d.doc, con009({ fase: FASE, etapa: SIN_ETAPA }), '009');
  assert.equal(detalle(d).Etapa, FASE);
  assert.doesNotMatch(d.el('mv-detalle').todoElTexto().replace(/Ahora[^]*$/, ''), /SIN DATO/);
  pintarLateral(d.doc, con009({ fase: null, etapa: SIN_ETAPA }), '009');
  assert.equal(detalle(d).Etapa, 'SIN DATO');
  pintarLateral(d.doc, con009({ fase: FASE }), '009');
  assert.match(detalle(d).Etapa, /^REVISIÓN · inferido · hace 12 min$/);
  assert.equal(detalle(d).Fase, FASE, 'con etapa con dato la fase va en su propia fila (orden 30-12-C), no en lugar de la etapa');
  assert.equal(d.el('mv-detalle').todoElTexto().split(FASE).length - 1, 1);
});

test('panel: el detalle se repinta cuando cambia solo el dueño, el siguiente o la fase', () => {
  const d = crearDocMonitor();
  pintarLateral(d.doc, con009({ dueno: DUENO, siguiente: SIGUIENTE, fase: FASE, etapa: SIN_ETAPA }), '009');
  pintarLateral(d.doc, con009({ dueno: 'Fábrica Cerebro', siguiente: SIGUIENTE, fase: FASE, etapa: SIN_ETAPA }), '009');
  assert.equal(detalle(d).Dueño, 'Fábrica Cerebro');
  pintarLateral(d.doc, con009({ dueno: 'Fábrica Cerebro', siguiente: 'PR 2 de la fase A', fase: FASE, etapa: SIN_ETAPA }), '009');
  assert.equal(detalle(d).Siguiente, 'PR 2 de la fase A');
  pintarLateral(d.doc, con009({ dueno: 'Fábrica Cerebro', siguiente: 'PR 2 de la fase A', fase: 'Fase B', etapa: SIN_ETAPA }), '009');
  assert.equal(detalle(d).Etapa, 'Fase B');
});

// ---------- seguridad, mapa y fecha ----------

test('un valor hostil en dueno, fase o siguiente no se pinta ni rompe: el documento falso lanza ante innerHTML y nada de eso aparece', () => {
  const d = crearDocMonitor();
  const m = con009({ dueno: '<b onclick=1>x</b>', fase: '<script>1</script>', siguiente: '<i>PR 1</i>', etapa: SIN_ETAPA });
  assert.doesNotThrow(() => pintar(d, m));
  assert.doesNotThrow(() => pintarLateral(d.doc, m, '009'));
  assert.doesNotMatch(d.escrituras.join('\n'), /<script|<b |<i>|onclick/);
  assert.equal(paresDeFila(fila(d, '009')).Etapa, 'SIN DATO', 'sin fase valida no hay nada que sustituir');
});

test('mapa (pastillas): no cambia: el alto fijo no recibe lineas nuevas, y «actualizado —» sigue sin pintarse con fecha vacia en las tres pantallas', () => {
  const d = crearDocMonitor();
  const m = con009({ dueno: DUENO, fase: FASE, siguiente: SIGUIENTE, fecha: '', etapa: SIN_ETAPA });
  pintar(d, m);
  pintarLateral(d.doc, m, '009');
  const p = pastilla(d, '009');
  assert.doesNotMatch(p.todoElTexto(), /Dueño|Siguiente|Fábrica|PR 1|fase/i, 'la pastilla es la de siempre');
  assert.equal(p.conClase('mv-pf').length, 0);
  for (const texto of [p.todoElTexto(), d.el('mv-filas').todoElTexto(), d.el('mv-detalle').todoElTexto()]) assert.doesNotMatch(texto, /actualizado/i);
  assert.match(p.atributos['aria-label'], /sin fecha$/);
});
