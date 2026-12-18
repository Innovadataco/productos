// @ts-check
/** Pintado del Home con un documento falso: todo por textContent, «sin dato» sin monitor, y los enlaces no dependen del dato. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pintarReloj, pintarCifras, pintarProyectos, pintarContinuar, pintarCargando, pintarAnuncio } from '../../sitio/app/home-pintar.mjs';
import { resumenProyectos, cifrasDeMonitor } from '../../sitio/app/home-modelo.mjs';
import { leerMonitor } from '../../sitio/app/monitor-modelo.mjs';
import { crearDocHome, HTML_HOME } from './home-doc.mjs';

const TEXTO = readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
const MONITOR = /** @type {any} */ (leerMonitor(TEXTO)).monitor;
const CIFRAS = cifrasDeMonitor(MONITOR);
const JUEVES_10_22 = Date.parse('2026-12-17T10:22:00-05:00');
const NOMBRE_DUENO = ['Je', 'lk'].join('');
const PROHIBIDOS = new RegExp(`${NOMBRE_DUENO}|alertas|sin login`, 'i');
const IDS_CIFRAS = ['home-c-decide', 'home-c-trabajando', 'home-op-trabajando', 'home-op-decide'];
const IDS_LINEA = ['home-l-decide', 'home-d-decide', 'home-l-trabajando', 'home-d-trabajando'];
const IDS_CONTEOS = ['home-n-en-curso', 'home-n-espera', 'home-n-en-pausa', 'home-n-cerrado'];

/** @param {string} id @param {string} estado @param {string} titulo */
const proy = (id, estado, titulo) => ({ id, codigo: `[${id}]`, titulo, estado, fecha: '2026-12-10', area: 'IDC' });

test('pintarReloj: escribe la fecha de Bogotá y el saludo de la hora', () => {
  const d = crearDocHome();
  pintarReloj(d.doc, JUEVES_10_22);
  assert.equal(d.el('home-fecha').textContent, 'JUEVES 17 DE DICIEMBRE · 10:22');
  assert.equal(d.el('home-saludo').textContent, 'Buenos días, Dirección.');
});

test('pintarReloj: los seis bordes del saludo, por instante de Bogotá', () => {
  const d = crearDocHome();
  const casos = [['04:59', 'Buenas noches'], ['05:00', 'Buenos días'], ['11:59', 'Buenos días'], ['12:00', 'Buenas tardes'], ['18:59', 'Buenas tardes'], ['19:00', 'Buenas noches']];
  for (const [hhmm, esperado] of casos) {
    pintarReloj(d.doc, Date.parse(`2026-12-17T${hhmm}:00-05:00`));
    assert.equal(d.el('home-saludo').textContent, `${esperado}, Dirección.`, hhmm);
  }
});

test('pintarReloj: se repinta con la hora nueva y no reescribe lo que no cambió', () => {
  const d = crearDocHome();
  pintarReloj(d.doc, JUEVES_10_22);
  const antes = d.escrituras.length;
  pintarReloj(d.doc, JUEVES_10_22 + 1000);
  assert.equal(d.escrituras.length, antes, 'mismo minuto: ninguna escritura');
  pintarReloj(d.doc, JUEVES_10_22 + 2 * 60 * 1000);
  assert.equal(d.el('home-fecha').textContent, 'JUEVES 17 DE DICIEMBRE · 10:24');
});

test('pintarReloj: un instante inválido deja la fecha vacía y no borra el saludo', () => {
  const d = crearDocHome();
  pintarReloj(d.doc, JUEVES_10_22);
  pintarReloj(d.doc, NaN);
  assert.equal(d.el('home-fecha').textContent, '');
  assert.equal(d.el('home-saludo').textContent, 'Buenos días, Dirección.');
});

test('pintarCifras: con el monitor de ejemplo, decide 1 y trabajando 2 en la línea y en la tarjeta', () => {
  const d = crearDocHome();
  pintarCifras(d.doc, CIFRAS);
  assert.equal(d.el('home-c-decide').textContent, '1');
  assert.equal(d.el('home-c-trabajando').textContent, '2');
  assert.equal(d.el('home-op-decide').textContent, '1');
  assert.equal(d.el('home-op-trabajando').textContent, '2');
});

test('pintarCifras: con null o sin contadores todo dice «sin dato»', () => {
  for (const cifras of [null, undefined, {}, { decide: undefined, trabajando: undefined }]) {
    const d = crearDocHome();
    pintarCifras(d.doc, /** @type {any} */ (cifras));
    for (const id of IDS_CIFRAS) assert.equal(d.el(id).textContent, 'sin dato', `${id} con ${JSON.stringify(cifras)}`);
  }
});

test('pintarCifras: un contador que no es entero no negativo dice «sin dato» y el otro sí se pinta', () => {
  const d = crearDocHome();
  pintarCifras(d.doc, /** @type {any} */ ({ trabajando: -1, decide: 0 }));
  assert.equal(d.el('home-c-trabajando').textContent, 'sin dato');
  assert.equal(d.el('home-op-trabajando').textContent, 'sin dato');
  assert.equal(d.el('home-c-decide').textContent, '0');
  assert.equal(d.el('home-op-decide').textContent, '0');
  pintarCifras(d.doc, /** @type {any} */ ({ trabajando: '3', decide: 1.5 }));
  for (const id of IDS_CIFRAS) assert.equal(d.el(id).textContent, 'sin dato', id);
});

test('pintarCifras: «sin dato» lleva la clase hm-sd y un número la pierde al volver el dato', () => {
  const d = crearDocHome();
  pintarCifras(d.doc, null);
  assert.equal(d.el('home-op-trabajando').classes.has('hm-sd'), true);
  pintarCifras(d.doc, CIFRAS);
  assert.equal(d.el('home-op-trabajando').classes.has('hm-sd'), false);
  pintarCifras(d.doc, null);
  assert.equal(d.el('home-op-trabajando').classes.has('hm-sd'), true);
});

/** @param {ReturnType<typeof crearDocHome>} d @returns {any[]} las filas de la lista de proyectos */
const filas = (d) => d.el('home-proyectos').hijos;

test('pintarProyectos: pinta hasta 4 filas con código, título y estado, y los cuatro conteos', () => {
  const d = crearDocHome();
  pintarProyectos(d.doc, resumenProyectos(MONITOR.proyectos));
  assert.equal(filas(d).length, 4);
  const [cod, titulo, estado] = filas(d)[0].hijos;
  assert.equal(cod.textContent, '[008]');
  assert.equal(titulo.textContent, 'Inversiones');
  assert.equal(estado.textContent, 'EN CURSO');
  assert.equal(estado.classes.has('hm-e-curso'), true);
  assert.equal(cod.classes.has('hm-cod'), true);
  assert.equal(titulo.classes.has('hm-titulo'), true);
  assert.deepEqual(IDS_CONTEOS.map((id) => d.el(id).textContent), ['4', '2', '3', '1']);
});

test('pintarProyectos: un proyecto sin código muestra una raya y cada estado su clase de color', () => {
  const d = crearDocHome();
  const lista = [proy('a', 'EN_CURSO', 'A'), proy('b', 'ESPERA', 'B'), proy('c', 'EN_PAUSA', 'C'), { ...proy('d', 'CERRADO', 'D'), codigo: '' }];
  pintarProyectos(d.doc, resumenProyectos(lista));
  const estados = filas(d).map((f) => [f.hijos[2].textContent, [...f.hijos[2].classes].filter((/** @type {string} */ c) => c.startsWith('hm-e-'))[0]]);
  assert.deepEqual(estados, [['EN CURSO', 'hm-e-curso'], ['ESPERA', 'hm-e-espera'], ['EN PAUSA', 'hm-e-pausa'], ['CERRADO', 'hm-e-cerrado']]);
  assert.equal(filas(d)[3].hijos[0].textContent, '—');
});

test('pintarProyectos: un título con HTML sale como texto: no se crea ningún <img> y el texto queda tal cual', () => {
  const d = crearDocHome();
  const malo = '<img src=x onerror=alert(1)>';
  pintarProyectos(d.doc, resumenProyectos([proy('a', 'EN_CURSO', malo)]));
  assert.equal(filas(d)[0].hijos[1].textContent, malo);
  assert.equal(d.creados.includes('img'), false);
  assert.equal(d.atributosEscritos.some(([, k]) => /^on/i.test(k)), false);
});

test('pintarProyectos: con null la lista dice «sin dato» y los cuatro conteos también', () => {
  const d = crearDocHome();
  pintarProyectos(d.doc, null);
  assert.equal(filas(d).length, 1);
  assert.equal(filas(d)[0].textContent, 'sin dato');
  for (const id of IDS_CONTEOS) assert.equal(d.el(id).textContent, 'sin dato', id);
});

test('pintarProyectos: una lista vacía dice «sin proyectos» y los conteos valen 0', () => {
  const d = crearDocHome();
  pintarProyectos(d.doc, resumenProyectos([]));
  assert.equal(filas(d).length, 1);
  assert.equal(filas(d)[0].textContent, 'sin proyectos');
  for (const id of IDS_CONTEOS) assert.equal(d.el(id).textContent, '0', id);
});

test('pintarProyectos: con el mismo resumen no reconstruye las filas (mismos nodos) y con otro sí', () => {
  const d = crearDocHome();
  pintarProyectos(d.doc, resumenProyectos([proy('a', 'EN_CURSO', 'A')]));
  const primero = filas(d)[0];
  pintarProyectos(d.doc, resumenProyectos([proy('a', 'EN_CURSO', 'A')]));
  assert.equal(filas(d)[0], primero);
  pintarProyectos(d.doc, resumenProyectos([proy('a', 'EN_CURSO', 'A'), proy('b', 'ESPERA', 'B')]));
  assert.equal(filas(d).length, 2);
  pintarProyectos(d.doc, null);
  assert.equal(filas(d).length, 1);
  pintarProyectos(d.doc, resumenProyectos([proy('a', 'EN_CURSO', 'A')]));
  assert.equal(filas(d).length, 1);
  assert.equal(filas(d)[0].hijos.length, 3, 'tras «sin dato» vuelve a armar la fila completa');
});

test('pintarContinuar: «operacion» y «mapa» muestran un enlace con su href y su texto', () => {
  const d = crearDocHome();
  pintarContinuar(d.doc, 'mapa');
  const a = d.el('home-continuar');
  assert.equal(a.getAttribute('href'), 'monitor.html');
  assert.equal(a.textContent, 'Continuar en Mapa vivo');
  assert.equal(a.classes.has('oculto'), false);
  pintarContinuar(d.doc, 'operacion');
  assert.equal(a.getAttribute('href'), 'index.html');
  assert.equal(a.textContent, 'Continuar en Control de operación');
});

test('pintarContinuar: con null, «inicio» o un valor raro el enlace queda oculto, sin href ni texto', () => {
  for (const raro of [null, undefined, 'inicio', '__proto__', 'constructor', 7, {}, 'MAPA']) {
    const d = crearDocHome();
    pintarContinuar(d.doc, 'mapa');
    pintarContinuar(d.doc, /** @type {any} */ (raro));
    const a = d.el('home-continuar');
    assert.equal(a.classes.has('oculto'), true, String(raro));
    assert.equal(a.getAttribute('href'), null, String(raro));
    assert.equal(a.textContent, '', String(raro));
  }
});

test('pintarContinuar: nunca navega por sí solo', () => {
  const d = crearDocHome();
  pintarContinuar(d.doc, 'mapa');
  pintarContinuar(d.doc, null);
  assert.deepEqual(d.navegaciones, []);
});

test('con null el pintado no escribe ningún href (los enlaces de las tarjetas no dependen del dato) y el HTML los trae fijos', () => {
  const d = crearDocHome();
  pintarCifras(d.doc, null);
  pintarProyectos(d.doc, null);
  pintarContinuar(d.doc, null);
  assert.equal(d.atributosEscritos.some(([, k]) => k === 'href'), false);
  assert.match(HTML_HOME, /<h2 class="hm-tarjeta-titulo" id="home-t-operacion"><a href="index\.html">Control de operación<\/a><\/h2>/);
  assert.match(HTML_HOME, /<h2 class="hm-tarjeta-titulo" id="home-t-mapa"><a href="monitor\.html">Mapa vivo · Proyectos<\/a><\/h2>/);
});

test('ninguna cadena escrita en el DOM contiene el nombre del dueño, «alertas» ni «Sin login» (con dato, sin dato y con continuar)', () => {
  const d = crearDocHome();
  pintarReloj(d.doc, JUEVES_10_22);
  pintarCifras(d.doc, CIFRAS);
  pintarProyectos(d.doc, resumenProyectos(MONITOR.proyectos));
  pintarContinuar(d.doc, 'operacion');
  pintarCargando(d.doc);
  pintarAnuncio(d.doc, 'Sin datos del monitor: no se pudo leer.');
  pintarCifras(d.doc, null);
  pintarProyectos(d.doc, null);
  pintarContinuar(d.doc, null);
  assert.ok(d.escrituras.length > 20, `${d.escrituras.length} escrituras`);
  for (const e of d.escrituras) assert.doesNotMatch(e, PROHIBIDOS, e);
  assert.doesNotMatch(HTML_HOME, PROHIBIDOS);
});

const linea = (/** @type {ReturnType<typeof crearDocHome>} */ d) => IDS_LINEA.map((id) => d.el(id).textContent);

test('M4 · pintarCifras: la línea concuerda en número: «1 decisión espera por Dirección · 1 sesión trabajando» y con otro N, plural', () => {
  const d = crearDocHome();
  pintarCifras(d.doc, { decide: 1, trabajando: 1 });
  assert.equal(`${d.el('home-l-decide').textContent}${d.el('home-c-decide').textContent}${d.el('home-d-decide').textContent}`, '1 decisión espera por Dirección');
  assert.equal(`${d.el('home-l-trabajando').textContent}${d.el('home-c-trabajando').textContent}${d.el('home-d-trabajando').textContent}`, '1 sesión trabajando');
  pintarCifras(d.doc, { decide: 0, trabajando: 2 });
  assert.deepEqual(linea(d), ['', ' decisiones esperan por Dirección', '', ' sesiones trabajando']);
  assert.equal(d.el('home-c-decide').textContent, '0');
  pintarCifras(d.doc, CIFRAS);
  assert.equal(d.el('home-d-decide').textContent, ' decisión espera por Dirección');
});

test('M4 · pintarCifras: sin dato la línea se lee «Decisiones por Dirección: sin dato · Sesiones trabajando: sin dato»', () => {
  const d = crearDocHome();
  pintarCifras(d.doc, null);
  assert.deepEqual(linea(d), ['Decisiones por Dirección: ', '', 'Sesiones trabajando: ', '']);
  assert.equal(d.el('home-c-decide').textContent, 'sin dato');
  assert.equal(d.el('home-c-trabajando').textContent, 'sin dato');
  pintarCifras(d.doc, { decide: 3, trabajando: 'x' });
  assert.deepEqual(linea(d), ['', ' decisiones esperan por Dirección', 'Sesiones trabajando: ', '']);
});

test('decide_direccion null del contrato (sin marca configurada): «sin dato» en la línea y la tarjeta, nunca 0; trabajando sigue con su cifra', () => {
  const o = JSON.parse(TEXTO);
  o.contadores.decide_direccion = null;
  const cifras = cifrasDeMonitor(/** @type {any} */ (leerMonitor(JSON.stringify(o))).monitor);
  const d = crearDocHome();
  pintarCifras(d.doc, cifras);
  assert.equal(d.el('home-c-decide').textContent, 'sin dato');
  assert.equal(d.el('home-op-decide').textContent, 'sin dato');
  assert.equal(d.el('home-op-decide').classes.has('hm-sd'), true);
  assert.equal(`${d.el('home-l-decide').textContent}${d.el('home-c-decide').textContent}${d.el('home-d-decide').textContent}`, 'Decisiones por Dirección: sin dato');
  assert.equal(d.el('home-c-trabajando').textContent, '2');
  assert.equal(d.el('home-op-trabajando').textContent, '2');
  pintarCifras(d.doc, CIFRAS);
  assert.equal(d.el('home-op-decide').classes.has('hm-sd'), false, 'al volver el dato, deja de ser sin dato');
  assert.equal(d.el('home-c-decide').textContent, '1');
});

test('M3 · pintarCargando: cifras, conteos y lista dicen «cargando» (no «sin dato») y la línea se lee con su rótulo', () => {
  const d = crearDocHome();
  pintarCargando(d.doc);
  for (const id of [...IDS_CIFRAS, ...IDS_CONTEOS]) assert.equal(d.el(id).textContent, 'cargando', id);
  assert.equal(filas(d).length, 1);
  assert.equal(filas(d)[0].textContent, 'cargando');
  assert.deepEqual(linea(d), ['Decisiones por Dirección: ', '', 'Sesiones trabajando: ', '']);
  pintarCifras(d.doc, CIFRAS);
  pintarProyectos(d.doc, resumenProyectos(MONITOR.proyectos));
  assert.equal(d.el('home-op-trabajando').textContent, '2');
  assert.equal(filas(d).length, 4, 'del «cargando» se pasa a las filas');
});

test('M3 · pintarAnuncio: escribe en la región #home-estado solo si el texto cambia', () => {
  const d = crearDocHome();
  assert.equal(d.el('home-estado').getAttribute('role'), null, 'el rol lo trae el HTML, no el codigo');
  pintarAnuncio(d.doc, 'Sin datos del monitor: no se pudo leer.');
  assert.equal(d.el('home-estado').textContent, 'Sin datos del monitor: no se pudo leer.');
  const antes = d.escrituras.length;
  pintarAnuncio(d.doc, 'Sin datos del monitor: no se pudo leer.');
  assert.equal(d.escrituras.length, antes);
});
