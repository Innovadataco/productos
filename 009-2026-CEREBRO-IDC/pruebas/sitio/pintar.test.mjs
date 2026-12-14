// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pintarReloj, pintarVista, pintarSinFoto, dibujarLineas, marcarParpadeo } from '../../sitio/app/pintar.mjs';
import { armarVista } from '../../sitio/app/vista.mjs';
import { LINEAS } from '../../sitio/app/mapa.mjs';
import { crearDocFalso } from './doc-falso.mjs';

const AHORA = Date.UTC(2026, 11, 17, 15, 22, 0);
const vistaBuena = () => armarVista(JSON.parse(readFileSync(new URL('./foto-pagina.ficticio.json', import.meta.url), 'utf8')), AHORA);
/** @param {Map<string, any>} els @param {string} id */
const t = (els, id) => els.get(id).textContent;
/** @param {Map<string, any>} els @param {string} id */
const clases = (els, id) => [...els.get(id).clases].sort();

test('el documento falso tiene los ids del index.html y lanza ante innerHTML, outerHTML, style y setAttribute(style)', () => {
  const { elementos } = crearDocFalso();
  assert.ok(elementos.size > 60);
  const el = elementos.get('reloj');
  assert.throws(() => { el.innerHTML = 'x'; });
  assert.throws(() => { el.outerHTML = 'x'; });
  assert.throws(() => el.style);
  assert.throws(() => el.insertAdjacentHTML('beforeend', 'x'));
  assert.throws(() => el.setAttribute('style', 'x'));
  assert.throws(() => el.classList.add('c-fucsia'));
});

test('pintarReloj escribe HH:MM:SS de Bogotá con textContent', () => {
  const { doc, elementos } = crearDocFalso();
  pintarReloj(doc, AHORA);
  assert.equal(t(elementos, 'reloj'), '10:22:00');
});

test('pintarVista: cabecera, barra y pie desde la vista, con su color por clase', () => {
  const { doc, elementos } = crearDocFalso();
  pintarVista(doc, vistaBuena());
  assert.equal(t(elementos, 'cab-estado-texto'), 'NOMINAL');
  assert.deepEqual(clases(elementos, 'cab-estado'), ['c-verde']);
  assert.equal(t(elementos, 'cab-bandeja'), '3 abiertos');
  assert.deepEqual(clases(elementos, 'cab-bandeja'), ['c-ambar']);
  assert.equal(t(elementos, 'cab-odin'), 'SINCRONIZADO · 10:07');
  assert.equal(t(elementos, 'barra-estado'), 'EN VIVO · foto 10:20');
  assert.deepEqual(clases(elementos, 'barra-estado'), ['c-cian']);
  assert.equal(t(elementos, 'pie-1'), 'Solo lectura · se actualiza cada 5 minutos · última foto 17-12 10:20 · Cerebro IDC [009]');
  assert.deepEqual([...doc.body.clases], ['estado-viva']);
});

test('pintarVista: los 12 nodos con su línea y su color; el nombre en pausa se pinta de gris claro', () => {
  const { doc, elementos } = crearDocFalso();
  pintarVista(doc, vistaBuena());
  assert.equal(t(elementos, 'nodo-lider-estado'), 'TRABAJANDO');
  assert.deepEqual(clases(elementos, 'nodo-lider-estado'), ['c-cian']);
  assert.equal(t(elementos, 'nodo-produccion-estado'), 'SANO · 4/4 PRODUCTOS');
  assert.equal(t(elementos, 'nodo-direccion-estado'), 'DECIDE');
  assert.deepEqual(clases(elementos, 'nodo-fabrica_pi-nombre'), ['c-gris-claro']);
  assert.deepEqual(clases(elementos, 'nodo-lider-nombre'), []);
});

test('pintarVista: las filas de la consola se llenan y las sobrantes quedan vacías y ocultas', () => {
  const { doc, elementos } = crearDocFalso();
  pintarVista(doc, vistaBuena());
  assert.equal(t(elementos, 'fila-0-hora'), '10:15');
  assert.equal(t(elementos, 'fila-0-etiqueta'), 'COMMIT');
  assert.deepEqual(clases(elementos, 'fila-0-etiqueta'), ['c-verde']);
  assert.equal(t(elementos, 'fila-4-frase'), 'BI · responde de nuevo');
  assert.deepEqual(clases(elementos, 'fila-0'), []);
  for (const i of [5, 6, 7]) {
    assert.equal(t(elementos, `fila-${i}-frase`), '');
    assert.deepEqual(clases(elementos, `fila-${i}`), ['oculto']);
  }
});

test('pintarVista: sin eventos muestra el texto de «sin eventos» y todas las filas ocultas', () => {
  const { doc, elementos } = crearDocFalso();
  const f = JSON.parse(readFileSync(new URL('./foto-pagina.ficticio.json', import.meta.url), 'utf8'));
  f.eventos = [];
  pintarVista(doc, armarVista(f, AHORA));
  assert.equal(t(elementos, 'consola-vacia'), 'Sin eventos en las últimas 24 horas.');
  assert.deepEqual(clases(elementos, 'consola-vacia'), []);
  assert.deepEqual(clases(elementos, 'fila-0'), ['oculto']);
});

test('pintarVista con foto vieja: clase estado-vieja y SIN DATOS en rojo', () => {
  const { doc, elementos } = crearDocFalso();
  pintarVista(doc, armarVista(JSON.parse(readFileSync(new URL('./foto-pagina.ficticio.json', import.meta.url), 'utf8')), AHORA + 3600000));
  assert.deepEqual([...doc.body.clases], ['estado-vieja']);
  assert.equal(t(elementos, 'cab-estado-texto'), 'SIN DATOS');
  assert.deepEqual(clases(elementos, 'cab-estado'), ['c-rojo']);
  assert.equal(t(elementos, 'barra-estado'), 'SIN DATOS DESDE 10:20');
});

test('repintar quita las clases de color anteriores (no se acumulan)', () => {
  const { doc, elementos } = crearDocFalso();
  pintarVista(doc, vistaBuena());
  const f = JSON.parse(readFileSync(new URL('./foto-pagina.ficticio.json', import.meta.url), 'utf8'));
  f.cabecera.estado_general = 'FALLA';
  f.nodos.lider.estado = 'EN_PAUSA';
  pintarVista(doc, armarVista(f, AHORA));
  assert.deepEqual(clases(elementos, 'cab-estado'), ['c-rojo']);
  assert.deepEqual(clases(elementos, 'nodo-lider-estado'), ['c-gris']);
  assert.deepEqual(clases(elementos, 'nodo-lider-nombre'), ['c-gris-claro']);
});

test('pintarVista solo usa textContent y clases de la lista: una clase ajena lanza', () => {
  const { doc } = crearDocFalso();
  const v = JSON.parse(JSON.stringify(vistaBuena()));
  v.cabecera.estado.color = 'c-fucsia';
  assert.throws(() => pintarVista(doc, v), TypeError);
  const w = JSON.parse(JSON.stringify(vistaBuena()));
  w.nodos[1].linea.color = 'estado-viva';
  assert.throws(() => pintarVista(doc, w), TypeError);
});

for (const estado of /** @type {const} */ (['cargando', 'error'])) {
  test(`pintarSinFoto(${estado}): vacía todo valor de una foto, sin texto en su lugar, y la cabecera dice SIN DATOS`, () => {
    const { doc, elementos } = crearDocFalso();
    pintarVista(doc, vistaBuena());
    pintarSinFoto(doc, estado);
    assert.deepEqual([...doc.body.clases], [`estado-${estado}`]);
    assert.equal(t(elementos, 'cab-estado-texto'), 'SIN DATOS');
    assert.deepEqual(clases(elementos, 'cab-estado'), ['c-rojo']);
    const vacios = ['cab-bandeja', 'cab-odin', 'barra-estado', 'pie-1', 'consola-vacia', 'nodo-lider-estado', 'nodo-github-estado', 'nodo-direccion-estado', 'nodo-bandeja-estado'];
    for (let i = 0; i < 8; i += 1) vacios.push(`fila-${i}-hora`, `fila-${i}-etiqueta`, `fila-${i}-frase`);
    for (const id of vacios) assert.equal(t(elementos, id), '', id);
    for (const id of ['cab-bandeja', 'barra-estado', 'nodo-lider-estado', 'fila-0-etiqueta', 'nodo-fabrica_pi-nombre']) assert.deepEqual(clases(elementos, id), [], id);
    assert.deepEqual(clases(elementos, 'fila-0'), ['oculto']);
  });
}

test('dibujarLineas crea las 11 polilíneas SVG con points y clase linea, sin estilos', () => {
  const { doc, elementos, creados } = crearDocFalso();
  dibujarLineas(doc);
  assert.equal(creados.length, 11);
  assert.equal(elementos.get('lineas').hijos.length, 11);
  creados.forEach((el, i) => {
    assert.equal(/** @type {any} */ (el).ns, 'http://www.w3.org/2000/svg');
    assert.equal(/** @type {any} */ (el).etiqueta, 'polyline');
    assert.equal(el.atributos.points, LINEAS[i].puntos.map((p) => p.join(',')).join(' '));
    assert.deepEqual([...el.clases], ['linea']);
    assert.equal(el.atributos.id, `linea-${LINEAS[i].id}`);
  });
});

test('poner solo escribe cuando el texto cambia: repintar lo mismo no escribe nada', () => {
  const { doc, escrituras } = crearDocFalso();
  pintarVista(doc, vistaBuena());
  const tras1 = escrituras.length;
  assert.ok(tras1 > 0);
  pintarVista(doc, vistaBuena());
  assert.equal(escrituras.length, tras1);
  pintarSinFoto(doc, 'error');
  const tras2 = escrituras.length;
  pintarSinFoto(doc, 'error');
  pintarSinFoto(doc, 'cargando');
  assert.equal(escrituras.length, tras2);
});

test('poner escribe solo lo que cambió: cambiar una celda escribe esa celda y nada más', () => {
  const { doc, escrituras } = crearDocFalso();
  pintarVista(doc, vistaBuena());
  const antes = escrituras.length;
  const f = JSON.parse(readFileSync(new URL('./foto-pagina.ficticio.json', import.meta.url), 'utf8'));
  f.cabecera.bandeja_abiertos = 4;
  pintarVista(doc, armarVista(f, AHORA));
  assert.deepEqual(escrituras.slice(antes), ['4 abiertos', '4 ABIERTOS']);
});

test('pintarVista y pintarSinFoto avisan si el texto de ESTADO cambió', () => {
  const { doc } = crearDocFalso();
  assert.equal(pintarSinFoto(doc, 'cargando'), true);
  assert.equal(pintarSinFoto(doc, 'error'), false);
  assert.equal(pintarVista(doc, vistaBuena()), true);
  assert.equal(pintarVista(doc, vistaBuena()), false);
  const f = JSON.parse(readFileSync(new URL('./foto-pagina.ficticio.json', import.meta.url), 'utf8'));
  f.cabecera.estado_general = 'FALLA';
  assert.equal(pintarVista(doc, armarVista(f, AHORA)), true);
  assert.equal(pintarSinFoto(doc, 'error'), true);
});

test('marcarParpadeo enciende y apaga la clase parpadea solo en el punto de ESTADO', () => {
  const { doc, elementos } = crearDocFalso();
  marcarParpadeo(doc, true);
  assert.deepEqual(clases(elementos, 'cab-punto'), ['parpadea']);
  marcarParpadeo(doc, true);
  assert.deepEqual(clases(elementos, 'cab-punto'), ['parpadea']);
  marcarParpadeo(doc, false);
  assert.deepEqual(clases(elementos, 'cab-punto'), []);
  assert.deepEqual(clases(elementos, 'cab-estado'), []);
});

test('el pintado no escribe el «●»: las líneas de estado salen sin él (lo pone el CSS)', () => {
  const { doc, escrituras } = crearDocFalso();
  pintarVista(doc, vistaBuena());
  assert.equal(escrituras.some((e) => e.includes('●')), false);
});

/** @param {{doc: any, elementos: Map<string, any>}} d @returns {number} toques a listas de clases en todo el documento */
const toquesDeClase = (d) => d.doc.body.operacionesClase + [...d.elementos.values()].reduce((a, e) => a + e.operacionesClase, 0);

test('colorear y la clase de estado solo tocan las clases si algo cambia: repintar lo mismo no toca ninguna lista', () => {
  const d = crearDocFalso();
  pintarVista(d.doc, vistaBuena());
  const antes = toquesDeClase(d);
  assert.ok(antes > 0);
  pintarVista(d.doc, vistaBuena());
  assert.equal(toquesDeClase(d), antes);
  pintarSinFoto(d.doc, 'error');
  const trasError = toquesDeClase(d);
  pintarSinFoto(d.doc, 'error');
  assert.equal(toquesDeClase(d), trasError);
});

test('colorear: un cambio de color quita el anterior y deja uno solo; volver al mismo no toca nada', () => {
  const d = crearDocFalso();
  const f = JSON.parse(readFileSync(new URL('./foto-pagina.ficticio.json', import.meta.url), 'utf8'));
  pintarVista(d.doc, vistaBuena());
  assert.deepEqual(clases(d.elementos, 'cab-estado'), ['c-verde', 'valor'].filter((c) => c !== 'valor'));
  f.cabecera.estado_general = 'FALLA';
  pintarVista(d.doc, armarVista(f, AHORA));
  assert.deepEqual(clases(d.elementos, 'cab-estado'), ['c-rojo']);
});

test('marcarParpadeo y el ocultado de filas no tocan la lista si ya está como se pide', () => {
  const d = crearDocFalso();
  marcarParpadeo(d.doc, false);
  assert.equal(d.elementos.get('cab-punto').operacionesClase, 0);
  marcarParpadeo(d.doc, true);
  const una = d.elementos.get('cab-punto').operacionesClase;
  marcarParpadeo(d.doc, true);
  assert.equal(d.elementos.get('cab-punto').operacionesClase, una);
  pintarVista(d.doc, vistaBuena());
  const filas = d.elementos.get('fila-7').operacionesClase;
  pintarVista(d.doc, vistaBuena());
  assert.equal(d.elementos.get('fila-7').operacionesClase, filas);
});

test('dibujarLineas es idempotente: llamarla dos veces deja las 11 líneas, sin duplicados', () => {
  const { doc, creados } = crearDocFalso();
  dibujarLineas(doc);
  dibujarLineas(doc);
  assert.equal(creados.length, LINEAS.length);
  const svg = doc.getElementById('lineas');
  assert.equal(svg.hijos.length, LINEAS.length);
  assert.equal(new Set(svg.hijos.map((/** @type {any} */ h) => h.atributos.id)).size, LINEAS.length);
});

test('ida y vuelta: foto buena, pintarSinFoto y la misma foto devuelven todos los textos y clases', () => {
  const d = crearDocFalso();
  pintarVista(d.doc, vistaBuena());
  const instantanea = () => [...d.elementos.entries()].map(([id, e]) => [id, e.textContent, [...e.clases].sort().join(' ')].join('|')).concat([[...d.doc.body.clases].join(' ')]);
  const primera = instantanea();
  pintarSinFoto(d.doc, 'error');
  assert.notDeepEqual(instantanea(), primera);
  assert.equal(d.elementos.get('cab-bandeja').textContent, '');
  assert.equal(d.elementos.get('nodo-lider-estado').textContent, '');
  pintarVista(d.doc, vistaBuena());
  assert.deepEqual(instantanea(), primera);
});
