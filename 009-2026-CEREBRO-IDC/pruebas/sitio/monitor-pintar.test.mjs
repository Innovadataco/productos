// @ts-check
/** Pintado del Mapa vivo sobre un documento falso: filas, bandas, panel; todo con textContent y sin romperse con campos vacíos. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { leerMonitor } from '../../sitio/app/monitor-modelo.mjs';
import { pintarMonitor, pintarAviso, pintarPausa, pintarPie } from '../../sitio/app/monitor-pintar.mjs';
import { pintarLateral } from '../../sitio/app/monitor-lateral.mjs';
import { abrirLateral, cerrarLateral, lateralAbierto } from '../../sitio/app/monitor-panel.mjs';
import { crearDocMonitor } from './monitor-doc.mjs';

const TEXTO = readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
/** @param {(o: any) => void} [mutar] @returns {any} */
const leer = (mutar) => { const o = JSON.parse(TEXTO); mutar?.(o); const r = leerMonitor(JSON.stringify(o)); assert.equal(r.ok, true); return /** @type {any} */ (r).monitor; };
const SIN_TEMPORIZADOR = (/** @type {() => void} */ _fn, /** @type {number} */ _ms) => () => {};
/** @param {any} d @param {any} m @param {object} [extra] */
const pintar = (d, m, extra = {}) => pintarMonitor(d.doc, m, { filtro: null, cambios: [], programar: SIN_TEMPORIZADOR, ...extra });
/** @param {any} d @param {string} id */
const fila = (d, id) => d.el('mv-filas').hijos.find((/** @type {any} */ li) => li.conClase('mv-ficha')[0]?.atributos['data-id'] === id);

test('el fixture se pinta: 5 filas de proyecto, 3 contadores y 3 bandas con las 10 píldoras', () => {
  const d = crearDocMonitor();
  pintar(d, leer());
  assert.equal(d.el('mv-filas').hijos.length, 5);
  assert.deepEqual(['mv-c-trabajando', 'mv-c-revision', 'mv-c-decide'].map((id) => d.el(id).textContent), ['2', '1', '1']);
  assert.equal(d.el('mv-bandas').hijos.length, 3);
  assert.equal(d.el('mv-bandas').conClase('mv-pastilla').length, 10);
  assert.equal(d.el('mv-cargando').classes.has('oculto'), true);
  assert.equal(d.doc.body.classList.contains('mv-cargando'), false);
});

test('la píldora de cada proyecto va en la columna de su etapa: inferido punteado (clase), en pausa sin ficha y tenue, sin dato gris', () => {
  const d = crearDocMonitor();
  pintar(d, leer());
  const p009 = fila(d, '009').conClase('mv-pil')[0];
  assert.ok(p009.classes.has('mv-col-2') && p009.classes.has('mv-inferido') && !p009.classes.has('mv-dato'));
  const p008 = fila(d, '008').conClase('mv-pil')[0];
  assert.ok(p008.classes.has('mv-col-1') && p008.classes.has('mv-inferido'));
  for (const id of ['002', '006', '007']) {
    assert.equal(fila(d, id).classes.has('mv-tenue'), true, id);
    assert.equal(fila(d, id).conClase('mv-pil').length, 0, `${id} sin ficha`);
  }
  assert.equal(fila(d, '009').classes.has('mv-tenue'), false);
  const sinDato = leer((o) => { o.proyectos[4].etapa.origen = 'sin_dato'; o.proyectos[4].fase = null; }); // monitor-6: con fase, la fase sustituye a «SIN DATO» (monitor6-dueno-fase.test.mjs)
  pintar(d, sinDato);
  assert.equal(fila(d, '009').conClase('mv-pil').length, 0);
  assert.equal(fila(d, '009').conClase('mv-sd')[0].textContent, 'SIN DATO');
  assert.equal(fila(d, '009').conClase('mv-sd')[0].classes.has('oculto'), false);
});

test('un cambio de etapa mueve la MISMA píldora (cambia su clase de columna, no se recrea) y rellena la línea', () => {
  const d = crearDocMonitor();
  pintar(d, leer());
  const antes = fila(d, '009').conClase('mv-pil')[0];
  assert.ok(fila(d, '009').conClase('mv-relleno')[0].classes.has('mv-lleno-2'));
  pintar(d, leer((o) => { o.proyectos[4].etapa.valor = 'DESPLIEGUE'; }));
  const despues = fila(d, '009').conClase('mv-pil')[0];
  assert.equal(despues, antes);
  assert.ok(despues.classes.has('mv-col-4') && !despues.classes.has('mv-col-2'));
  assert.ok(fila(d, '009').conClase('mv-relleno')[0].classes.has('mv-lleno-4'));
  assert.equal(d.el('mv-filas').hijos.length, 5, 'no se duplican filas');
});

test('el estado cambia de columna en el tablero: la misma pastilla cambia de mv-col y la banda se redimensiona', () => {
  const d = crearDocMonitor();
  pintar(d, leer());
  const past = () => d.el('mv-bandas').conClase('mv-pastilla').find((/** @type {any} */ b) => b.atributos['data-id'] === 'i1').padre;
  const antes = past();
  assert.ok(antes.classes.has('mv-col-3'), 'CERRADO es la columna 3');
  const idc = () => d.el('mv-bandas').conClase('mv-lienzo')[0];
  const alto0 = [...idc().classes].find((/** @type {string} */ c) => c.startsWith('mv-alto-'));
  pintar(d, leer((o) => { o.proyectos[5].estado = 'EN_PAUSA'; }));
  assert.equal(past(), antes);
  assert.ok(antes.classes.has('mv-col-2') && !antes.classes.has('mv-col-3'));
  const alto1 = [...idc().classes].find((/** @type {string} */ c) => c.startsWith('mv-alto-'));
  assert.notEqual(alto1, alto0);
});

test('25 filas en bandas: 25 pastillas, una por proyecto, y solo cambian de clase al repintar', () => {
  const d = crearDocMonitor();
  const m = leer((o) => {
    const base = o.proyectos[0];
    o.proyectos = Array.from({ length: 25 }, (_, i) => ({ ...base, id: `p${i}`, codigo: '', area: ['IDC', 'CGR', 'INV'][i % 3], titulo: `Fila ${i}`, estado: ['EN_CURSO', 'ESPERA', 'EN_PAUSA', 'CERRADO'][i % 4] }));
  });
  pintar(d, m);
  assert.equal(d.el('mv-bandas').conClase('mv-pastilla').length, 25);
  assert.equal(d.el('mv-filas').hijos.length, 0, 'sin código no hay fila de recorrido');
  const n = d.el('mv-bandas').conClase('mv-pila').length;
  pintar(d, m);
  assert.equal(d.el('mv-bandas').conClase('mv-pila').length, n);
});

test('campos faltantes o null: el [008] sin título (se llama «IDC · 4») ni objetivo, sin ceo_idc, sin contadores, sin pulso y sin eventos no rompen el DOM', () => {
  const d = crearDocMonitor();
  const m = leer((o) => {
    delete o.proyectos[3].titulo; o.proyectos[3].ahora.objetivo = null; o.proyectos[4].ahora = null; o.proyectos[4].etapa = null;
    delete o.ceo_idc; delete o.contadores; delete o.pulso; delete o.eventos; delete o.programadas; delete o.generado;
  });
  pintar(d, m);
  pintarLateral(d.doc, m, null);
  assert.equal(d.el('mv-c-trabajando').textContent, '—');
  assert.equal(d.el('mv-c-revision').textContent, '—');
  assert.equal(d.el('mv-c-decide').textContent, 'SIN DATO');
  assert.equal(d.el('mv-prog').hijos.length, 1);
  assert.equal(d.el('mv-prog').hijos[0].textContent, 'Tareas programadas: sin dato.');
  assert.equal(d.el('mv-ceo-estado').textContent, 'SIN DATO');
  assert.equal(fila(d, '008').conClase('mv-nombre')[0].textContent, 'IDC · 4');
  assert.match(fila(d, '008').todoElTexto(), /Desarrollo Inv · Edit · —/);
  assert.equal(d.el('mv-pulso').hijos.length, 0);
  assert.match(d.el('mv-pulso').atributos['aria-label'], /sin datos/i);
  assert.equal(d.el('mv-hist').hijos.length, 1);
  assert.equal(d.el('mv-hist').hijos[0].classes.has('mv-vacio'), true);
});

test('el pulso son 48 barras con altura 0 a 8 y el panel tiene la tira de 24 casillas', () => {
  const d = crearDocMonitor();
  const m = leer();
  pintar(d, m);
  pintarLateral(d.doc, m, null);
  assert.equal(d.el('mv-pulso').conClase('mv-barra').length, 48);
  assert.equal(d.el('mv-tira').conClase('mv-barra').length, 24);
  for (const b of d.el('mv-pulso').conClase('mv-barra')) assert.equal([...b.classes].filter((/** @type {string} */ c) => c.startsWith('mv-h-')).length, 1);
});

test('el CEO IDC: estado de la tabla de roles, hace N d, abiertos; SIN_DATO queda gris y sin cifras inventadas', () => {
  const d = crearDocMonitor();
  pintar(d, leer());
  assert.equal(d.el('mv-ceo-estado').textContent, 'ESPERANDO');
  assert.equal(d.el('mv-ceo-hace').textContent, 'hace 4 d');
  assert.equal(d.el('mv-ceo-abiertos').textContent, '11');
  pintar(d, leer((o) => { o.ceo_idc = { estado: 'SIN_DATO', origen: 'sin_dato', ultimo_item_bandeja_hace_min: 5, abiertos: 3 }; }));
  assert.equal(d.el('mv-ceo-estado').textContent, 'SIN DATO');
  assert.equal(d.el('mv-ceo-estado').classes.has('c-gris'), true);
});

test('el aviso moderado: nombra hasta 3 cambios y resume el resto; sin cambios no dice nada', () => {
  const d = crearDocMonitor();
  assert.equal(pintar(d, leer()), '');
  const cuatro = [
    { id: '008', tipo: 'estado', de: 'EN_CURSO', a: 'ESPERA' }, { id: '008', tipo: 'etapa', de: 'CONSTRUYE', a: 'INTEGRA' },
    { id: '009', tipo: 'estado', de: 'EN_CURSO', a: 'ESPERA' }, { id: '009', tipo: 'etapa', de: 'REVISION', a: 'PLAN' },
  ];
  assert.equal(pintar(d, leer(), { cambios: cuatro }), '[008] ESPERA; [008] Integra; [009] ESPERA; y 1 más');
  assert.equal(pintar(d, leer(), { cambios: cuatro.slice(0, 1) }), '[008] ESPERA');
  assert.equal(pintar(d, leer(), { cambios: [] }), '');
});

test('los cambios resaltan la píldora y el chip, y el resaltado se apaga con su temporizador', () => {
  const d = crearDocMonitor();
  pintar(d, leer());
  /** @type {(() => void)[]} */ const pendientes = [];
  const despues = leer((o) => { o.proyectos[4].etapa.valor = 'INTEGRA'; });
  pintar(d, despues, { cambios: [{ id: '009', tipo: 'etapa', de: 'REVISION', a: 'INTEGRA' }], programar: (/** @type {() => void} */ fn) => { pendientes.push(fn); return () => {}; } });
  const pil = fila(d, '009').conClase('mv-pil')[0];
  assert.equal(pil.classes.has('mv-cambio'), true);
  assert.equal(pendientes.length > 0, true);
  for (const f of pendientes) f();
  assert.equal(pil.classes.has('mv-cambio'), false);
});

test('el texto hostil de los datos se escribe como texto: nunca se interpreta (el documento falso lanza ante cualquier sumidero)', () => {
  const d = crearDocMonitor();
  const feo = '<img src=x onerror=alert(1)> &amp; "comillas" </script>';
  const m = leer((o) => { o.proyectos[4].titulo = feo; o.proyectos[3].ahora.rol = feo; o.eventos[0].titulo = feo; o.programadas[0].nombre = feo; o.proyectos[6].titulo = feo; });
  pintar(d, m);
  pintarLateral(d.doc, m, null);
  pintarLateral(d.doc, m, '009');
  assert.ok(d.escrituras.some((t) => t.includes(feo.slice(0, 40))), 'el texto llegó tal cual, como texto');
});

test('pintarAviso y pintarPausa: el error se ve y se quita; la pausa cambia botón, aria-pressed y clase', () => {
  const d = crearDocMonitor();
  pintarAviso(d.doc, 'No se pudo leer');
  assert.equal(d.el('mv-aviso').textContent, 'No se pudo leer');
  assert.equal(d.el('mv-aviso').classes.has('oculto'), false);
  pintarAviso(d.doc, null);
  assert.equal(d.el('mv-aviso').classes.has('oculto'), true);
  pintarPausa(d.doc, true);
  assert.equal(d.el('mv-pausa').textContent, 'Reanudar');
  assert.equal(d.el('mv-pausa').atributos['aria-pressed'], undefined, 'un solo patrón: texto variable, sin aria-pressed');
  assert.equal(d.doc.body.classList.contains('mv-pausada'), true);
  pintarPausa(d.doc, false);
  assert.equal(d.el('mv-pausa').textContent, 'Pausar');
  assert.equal(d.doc.body.classList.contains('mv-pausada'), false);
});

test('panel lateral: el filtro por proyecto deja su historial y su detalle; sin filtro no hay detalle; programadas con su estado', () => {
  const d = crearDocMonitor();
  const m = leer();
  pintarLateral(d.doc, m, null);
  assert.equal(d.el('mv-hist').hijos.length, 9);
  assert.equal(d.el('mv-detalle-sec').classes.has('oculto'), true);
  assert.equal(d.el('mv-prog').hijos.length, 3);
  assert.match(d.el('mv-prog').todoElTexto(), /FALLO/);
  assert.deepEqual(d.el('mv-prog').conClase('mv-tipo').map((/** @type {any} */ t) => [t.textContent, t.classes.has('mv-ok'), t.classes.has('mv-fallo')]), [['OK', true, false], ['OK', true, false], ['FALLO', false, true]]);
  assert.equal(d.el('mv-filtro').hijos.length, 10, 'las 10 filas (el «Todos» fijo es del HTML, que el documento falso no arma)');
  pintarLateral(d.doc, m, '009');
  assert.equal(d.el('mv-hist').hijos.length, 3);
  assert.equal(d.el('mv-detalle-sec').classes.has('oculto'), false);
  assert.match(d.el('mv-detalle').todoElTexto(), /REVISIÓN/);
  assert.equal(d.el('mv-filtro').value, '009');
  assert.equal(d.el('mv-tareas').hijos.length, 1);
  assert.match(d.el('mv-hist').todoElTexto(), /Desarrollo Cerebro → Fábrica Cerebro/);
});

test('abrir el panel: el fondo queda inerte, el botón ☰ dice expandido, el foco va al título; cerrar lo devuelve a quien lo abrió', () => {
  const d = crearDocMonitor();
  const origen = d.el('mv-menu');
  assert.equal(lateralAbierto(d.doc), false);
  abrirLateral(d.doc, origen);
  assert.equal(lateralAbierto(d.doc), true);
  assert.equal(d.el('mv-fondo').atributos.inert, '');
  assert.equal(d.el('mv-menu').atributos['aria-expanded'], 'true');
  assert.equal(d.el('mv-lateral-t').enfocado, 1);
  assert.equal(cerrarLateral(d.doc), true);
  assert.equal(lateralAbierto(d.doc), false);
  assert.equal(d.el('mv-fondo').atributos.inert, undefined);
  assert.equal(d.el('mv-menu').atributos['aria-expanded'], 'false');
  assert.equal(origen.enfocado, 1);
  assert.equal(cerrarLateral(d.doc), false);
});

test('si quien abrió el panel ya no existe, el foco vuelve al botón ☰', () => {
  const d = crearDocMonitor();
  const fantasma = d.doc.createElement('button');
  abrirLateral(d.doc, fantasma);
  cerrarLateral(d.doc);
  assert.equal(fantasma.enfocado, 0);
  assert.equal(d.el('mv-menu').enfocado, 1);
});

test('al volver las filas que el filtro quitó, la fila que ya estaba NO se mueve (si no, perdería el foco) y el orden queda por estado y luego por código (orden 30-12-C: 008 y 009 en curso, delante de 002, 006 y 007 en pausa)', () => {
  const d = crearDocMonitor();
  pintar(d, leer(), { filtro: '009' });
  assert.equal(d.el('mv-filas').hijos.length, 1);
  const f009 = d.el('mv-filas').hijos[0];
  let movida = 0;
  const original = d.el('mv-filas').removeChild.bind(d.el('mv-filas'));
  d.el('mv-filas').removeChild = (/** @type {any} */ h) => { if (h === f009) movida += 1; return original(h); };
  pintar(d, leer(), { filtro: null });
  assert.equal(d.el('mv-filas').hijos.length, 5);
  assert.equal(movida, 0);
  assert.equal(d.el('mv-filas').hijos[1], f009, 'la fila que ya estaba queda en su lugar nuevo (la segunda: detras de 008)');
  assert.deepEqual(d.el('mv-filas').hijos.map((/** @type {any} */ li) => li.conClase('mv-ficha')[0].atributos['data-id']), ['008', '009', '002', '006', '007']);
});

test('el pie dice la verdad: «se actualiza cada 5 s» solo si corre; en pausa dice «en pausa» y la última lectura; la hora va en Bogotá aunque llegue en UTC', () => {
  const d = crearDocMonitor();
  const m = leer();
  pintarPie(d.doc, m, false);
  assert.match(d.el('mv-pie').textContent, /se actualiza cada 5 s/);
  assert.match(d.el('mv-pie').textContent, /datos de las 23:59/);
  pintarPie(d.doc, m, true);
  assert.match(d.el('mv-pie').textContent, /en pausa · última lectura 23:59/);
  assert.equal(/cada 5 s/.test(d.el('mv-pie').textContent), false);
  const utc = leer((o) => { o.generado = '2026-12-18T04:59:00Z'; });
  pintarPie(d.doc, utc, false);
  assert.match(d.el('mv-pie').textContent, /datos de las 23:59/);
  pintarPie(d.doc, leer((o) => { o.generado = 'ayer'; }), false);
  assert.match(d.el('mv-pie').textContent, /datos de las —/);
  pintar(d, leer(), { pausada: true });
  assert.match(d.el('mv-pie').textContent, /en pausa/);
});

test('la píldora no se lee dos veces: su texto es aria-hidden (la etapa ya está en el dd)', () => {
  const d = crearDocMonitor();
  pintar(d, leer());
  assert.equal(fila(d, '009').conClase('mv-pil')[0].atributos['aria-hidden'], 'true');
  assert.match(fila(d, '009').todoElTexto(), /REVISIÓN · inferido/);
});

test('sin clasificar: lo de área o estado desconocido se ve en su línea (no desaparece) y se oculta si no hay', () => {
  const d = crearDocMonitor();
  pintar(d, leer());
  assert.equal(d.el('mv-sinclas').classes.has('oculto'), true);
  pintar(d, leer((o) => { o.proyectos[5].estado = 'ROTO'; o.proyectos[6].area = 'XXX'; }));
  assert.equal(d.el('mv-sinclas').classes.has('oculto'), false);
  assert.match(d.el('mv-sinclas').textContent, /^SIN CLASIFICAR · 2 · IDC · 6, XXX · 1$/);
  assert.equal(d.el('mv-bandas').conClase('mv-pastilla').length, 8);
  pintar(d, leer());
  assert.equal(d.el('mv-sinclas').classes.has('oculto'), true);
});

test('«próxima» de las programadas va en Bogotá aunque llegue en UTC o sin zona (sin zona: —)', () => {
  const d = crearDocMonitor();
  const m = leer((o) => { o.programadas[0].proxima = '2026-12-18T12:00:00Z'; o.programadas[1].proxima = '2026-12-18T05:00:00+00:00'; o.programadas[2].proxima = '2026-12-20T03:00'; });
  pintarLateral(d.doc, m, null);
  assert.deepEqual(d.el('mv-prog').conClase('mv-item-h').map((/** @type {any} */ h) => h.textContent), ['próxima 12-18 07:00', 'próxima 12-18 00:00', 'próxima —']);
});

test('contador DECIDE: null pinta «SIN DATO» (no 0, no «—»), 0 pinta «0» y trabajando y en revisión sin dato siguen con «—»', () => {
  const d = crearDocMonitor();
  const ids = ['mv-c-trabajando', 'mv-c-revision', 'mv-c-decide'];
  pintar(d, leer((o) => { o.contadores = { trabajando: null, en_revision: null, decide_direccion: null, agentes: 4 }; }));
  assert.deepEqual(ids.map((id) => d.el(id).textContent), ['—', '—', 'SIN DATO']);
  pintar(d, leer((o) => { o.contadores = { trabajando: 0, en_revision: 0, decide_direccion: 0, agentes: 4 }; }));
  assert.deepEqual(ids.map((id) => d.el(id).textContent), ['0', '0', '0']);
  pintar(d, leer((o) => { o.contadores.decide_direccion = null; }));
  assert.deepEqual(ids.map((id) => d.el(id).textContent), ['2', '1', 'SIN DATO'], 'del dato al sin dato en el mismo documento');
  pintar(d, leer());
  assert.deepEqual(ids.map((id) => d.el(id).textContent), ['2', '1', '1'], 'y de vuelta');
});

test('#mv-prog: null dice «Tareas programadas: sin dato.», [] dice «Sin tareas programadas.» y con tareas, sus filas; cada cambio se repinta', () => {
  const d = crearDocMonitor();
  const textoVacio = () => d.el('mv-prog').hijos.map((/** @type {any} */ h) => [h.classes.has('mv-vacio'), h.textContent]);
  pintarLateral(d.doc, leer((o) => { o.programadas = null; }), null);
  assert.deepEqual(textoVacio(), [[true, 'Tareas programadas: sin dato.']]);
  pintarLateral(d.doc, leer((o) => { o.programadas = []; }), null);
  assert.deepEqual(textoVacio(), [[true, 'Sin tareas programadas.']], 'de sin dato a sin tareas: la firma de la lista cuenta el texto vacío');
  pintarLateral(d.doc, leer((o) => { o.programadas = null; }), null);
  assert.deepEqual(textoVacio(), [[true, 'Tareas programadas: sin dato.']], 'y de sin tareas a sin dato');
  pintarLateral(d.doc, leer(), null);
  assert.equal(d.el('mv-prog').hijos.length, 3);
  assert.equal(d.el('mv-prog').conClase('mv-vacio').length, 0);
  pintarLateral(d.doc, leer((o) => { o.programadas = null; }), null);
  assert.deepEqual(textoVacio(), [[true, 'Tareas programadas: sin dato.']], 'de las filas al sin dato');
});

test('programadas null con el filtro de un proyecto: el panel sigue pintando historial y detalle sin romperse', () => {
  const d = crearDocMonitor();
  const m = leer((o) => { o.programadas = null; o.contadores.decide_direccion = null; });
  pintar(d, m, { filtro: '009' });
  pintarLateral(d.doc, m, '009');
  assert.equal(d.el('mv-detalle-sec').classes.has('oculto'), false);
  assert.equal(d.el('mv-prog').hijos[0].textContent, 'Tareas programadas: sin dato.');
  assert.equal(d.el('mv-c-decide').textContent, 'SIN DATO');
});
