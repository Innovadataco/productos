// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pintarReloj, pintarVista, pintarSinFoto, dibujarLineas, marcarParpadeo, instalarEscape } from '../../sitio/app/pintar.mjs';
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
  assert.equal(t(elementos, 'cab-bandeja'), '2 abiertos');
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

const FOTO_RUTA = new URL('./foto-pagina.ficticio.json', import.meta.url);
/** @returns {any} */
const fotoBase = () => JSON.parse(readFileSync(FOTO_RUTA, 'utf8'));
/** Hijos de la fila i de la consola: [botón, detalle], y los 4 spans del botón. @param {Map<string, any>} els @param {number} i */
const fila = (els, i) => {
  const li = els.get('filas').hijos[i];
  return { li, boton: li.hijos[0], detalle: li.hijos[1], hora: li.hijos[0].hijos[0], etiqueta: li.hijos[0].hijos[1], frase: li.hijos[0].hijos[2], texto: li.hijos[0].hijos[3] };
};

test('pintarVista: una fila por evento (botón con hora, etiqueta, frase y texto) y el detalle oculto', () => {
  const { doc, elementos } = crearDocFalso();
  pintarVista(doc, vistaBuena());
  assert.equal(elementos.get('filas').hijos.length, 7);
  const f = fila(elementos, 1);
  assert.equal(f.hora.textContent, '10:15');
  assert.equal(f.etiqueta.textContent, 'COMMIT');
  assert.deepEqual([...f.etiqueta.clases].sort(), ['c-verde', 'etiqueta-ev']);
  assert.equal(f.frase.textContent, '2 commits nuevos en el repo de código · Cerebro IDC');
  assert.equal(f.boton.atributos['aria-expanded'], 'false');
  assert.equal(f.boton.atributos.type, 'button');
  assert.equal(f.detalle.hidden, true);
  assert.equal(fila(elementos, 6).frase.textContent, 'BI · responde de nuevo');
});

test('pintarVista: el texto de la fila va en «· texto» y la fila sin texto queda con el botón inactivo', () => {
  const { doc, elementos } = crearDocFalso();
  pintarVista(doc, vistaBuena());
  assert.match(fila(elementos, 0).texto.textContent, /^· Read · /);
  assert.equal(fila(elementos, 0).boton.disabled, false);
  assert.equal(fila(elementos, 3).texto.textContent, '');
  assert.equal(fila(elementos, 3).boton.disabled, true);
});

test('pintarVista: sin eventos muestra el texto de «sin eventos» y ninguna fila', () => {
  const { doc, elementos } = crearDocFalso();
  const f = fotoBase();
  f.eventos = [];
  pintarVista(doc, armarVista(f, AHORA));
  assert.equal(t(elementos, 'consola-vacia'), 'Sin eventos en las últimas 24 horas.');
  assert.deepEqual(clases(elementos, 'consola-vacia'), []);
  assert.equal(elementos.get('filas').hijos.length, 0);
});

const MALICIOSO = '<img src=x onerror=alert(1)> "comillas" \'simples\' </script>';

test('texto real con etiquetas: se ve literal (textContent) y no se crea ningún elemento de más', () => {
  const { doc, elementos, creados } = crearDocFalso();
  const f = fotoBase();
  f.eventos[3] = { hora: '10:10', tipo: 'MENSAJE', de: 'lider', para: 'fabrica_pi', repo: null, producto: null, cantidad: null, texto: MALICIOSO, detalle: `${MALICIOSO}\nlínea 2` };
  f.bandeja[0].titulo = MALICIOSO;
  f.bandeja[0].cuerpo = MALICIOSO;
  f.nodos.lider.ultima_texto = MALICIOSO;
  f.eventos[0].texto = MALICIOSO;
  pintarVista(doc, armarVista(f, AHORA));
  assert.equal(fila(elementos, 3).texto.textContent, `· ${MALICIOSO}`);
  assert.equal(fila(elementos, 3).detalle.textContent, `${MALICIOSO}\n\n${MALICIOSO}\nlínea 2`);
  assert.match(elementos.get('lista-bandeja').hijos[0].hijos[1].textContent, /<img src=x onerror=alert\(1\)>/);
  assert.equal(elementos.get('nodo-lider-panel').textContent, `10:19 · ${MALICIOSO}`);
  const etiquetas = new Set(creados.map((el) => /** @type {any} */ (el).etiqueta));
  assert.deepEqual([...etiquetas].sort(), ['button', 'div', 'li', 'span']);
  assert.equal(etiquetas.has('img'), false);
});

test('texto con etiquetas: el documento falso lanza ante innerHTML, así que ningún pintado lo usó', () => {
  const { doc } = crearDocFalso();
  const f = fotoBase();
  f.eventos[0].texto = MALICIOSO;
  assert.doesNotThrow(() => pintarVista(doc, armarVista(f, AHORA)));
});

test('abrir una fila muestra su texto completo y marca aria-expanded; solo una abierta a la vez', () => {
  const { doc, elementos } = crearDocFalso();
  pintarVista(doc, vistaBuena());
  fila(elementos, 0).boton.disparar('click');
  assert.equal(fila(elementos, 0).boton.atributos['aria-expanded'], 'true');
  assert.equal(fila(elementos, 0).detalle.hidden, false);
  fila(elementos, 5).boton.disparar('click');
  assert.equal(fila(elementos, 0).boton.atributos['aria-expanded'], 'false');
  assert.equal(fila(elementos, 0).detalle.hidden, true);
  assert.equal(fila(elementos, 5).boton.atributos['aria-expanded'], 'true');
  fila(elementos, 5).boton.disparar('click');
  assert.equal(fila(elementos, 5).boton.atributos['aria-expanded'], 'false');
});

test('Esc cierra la fila abierta; otra tecla no', () => {
  const { doc, elementos } = crearDocFalso();
  instalarEscape(doc);
  pintarVista(doc, vistaBuena());
  fila(elementos, 0).boton.disparar('click');
  doc.disparar('keydown', { key: 'a' });
  assert.equal(fila(elementos, 0).detalle.hidden, false);
  doc.disparar('keydown', { key: 'Escape' });
  assert.equal(fila(elementos, 0).detalle.hidden, true);
  assert.equal(fila(elementos, 0).boton.atributos['aria-expanded'], 'false');
});

test('repintar con la misma foto no cierra la fila abierta; con un evento distinto en esa fila, sí', () => {
  const { doc, elementos } = crearDocFalso();
  pintarVista(doc, vistaBuena());
  fila(elementos, 0).boton.disparar('click');
  pintarVista(doc, vistaBuena());
  assert.equal(fila(elementos, 0).detalle.hidden, false);
  const f = fotoBase();
  f.eventos[0].texto = 'otra cosa';
  pintarVista(doc, armarVista(f, AHORA));
  assert.equal(fila(elementos, 0).detalle.hidden, true);
});

test('mensajes entre sesiones y BANDEJA: una lista por cada una, con de → para, hora y texto; ocultas si están vacías', () => {
  const { doc, elementos } = crearDocFalso();
  pintarVista(doc, vistaBuena());
  assert.deepEqual(clases(elementos, 'mensajes'), []);
  assert.deepEqual(clases(elementos, 'bandeja'), []);
  const m = elementos.get('lista-mensajes').hijos[0];
  assert.match(m.hijos[0].textContent, /^10:12 · Líder de Fábrica → Fábrica Cerebro$/);
  assert.ok(m.hijos[1].textContent.length > 0);
  assert.equal(elementos.get('lista-bandeja').hijos.length, 2);
  const f = fotoBase();
  f.eventos = f.eventos.filter((/** @type {any} */ e) => e.tipo !== 'SESION_MSG');
  f.bandeja = [];
  f.cabecera.bandeja_abiertos = 0;
  pintarVista(doc, armarVista(f, AHORA));
  assert.deepEqual(clases(elementos, 'mensajes'), ['oculto']);
  assert.deepEqual(clases(elementos, 'bandeja'), ['oculto']);
  assert.equal(elementos.get('lista-mensajes').hijos.length, 0);
});

test('panel de la última acción: con acción lleva «hora · texto», el foco (tabindex) y aria-describedby; sin acción se oculta', () => {
  const { doc, elementos } = crearDocFalso();
  pintarVista(doc, vistaBuena());
  const panel = elementos.get('nodo-lider-panel');
  assert.match(panel.textContent, /^10:19 · Edit /);
  assert.equal(panel.hidden, false);
  assert.equal(elementos.get('nodo-lider').atributos.tabindex, '0');
  assert.equal(elementos.get('nodo-lider').atributos['aria-describedby'], 'nodo-lider-panel');
  const sin = elementos.get('nodo-ceo_idc-panel');
  assert.equal(sin.textContent, '');
  assert.equal(sin.hidden, true);
  assert.equal(elementos.get('nodo-ceo_idc').atributos.tabindex, undefined);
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
    vacios.push('nodo-lider-panel');
    for (const id of vacios) assert.equal(t(elementos, id), '', id);
    for (const id of ['cab-bandeja', 'barra-estado', 'nodo-lider-estado', 'nodo-fabrica_pi-nombre']) assert.deepEqual(clases(elementos, id), [], id);
    assert.equal(elementos.get('filas').hijos.length, 0);
    assert.equal(elementos.get('lista-mensajes').hijos.length, 0);
    assert.equal(elementos.get('lista-bandeja').hijos.length, 0);
    assert.deepEqual(clases(elementos, 'mensajes'), ['oculto']);
    assert.deepEqual(clases(elementos, 'bandeja'), ['oculto']);
    assert.equal(elementos.get('nodo-lider-panel').hidden, true);
  });
}

test('pintarSinFoto en tiempo real: el aviso dice «Se reintenta sola.»; sin tiempo real no lo cambia', () => {
  const { doc, elementos } = crearDocFalso();
  pintarSinFoto(doc, 'error');
  assert.equal(t(elementos, 'aviso-error'), '');
  pintarSinFoto(doc, 'error', true);
  assert.equal(t(elementos, 'aviso-error'), 'No se pudo leer la foto. Se reintenta sola.');
});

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
  const creadosAntes = d.creados.length;
  const toques = d.creados.map((el) => el.operacionesClase);
  pintarVista(d.doc, vistaBuena());
  assert.equal(d.creados.length, creadosAntes, 'repintar lo mismo no crea elementos');
  assert.deepEqual(d.creados.map((el) => el.operacionesClase), toques, 'ni toca sus clases');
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

test('DESPLIEGUE: «EN PRODUCCIÓN» se resalta con la clase en-produccion; el que no corre, sin ella; sin estilo en línea', () => {
  const sha = '0123456789ab';
  const dep = (/** @type {string} */ texto) => ({ hora: '10:00', tipo: 'DESPLIEGUE', de: null, para: null, repo: 'cerebro', producto: 'cerebro', cantidad: null, texto, detalle: null });
  const { doc, elementos } = crearDocFalso();
  const f = fotoBase();
  f.eventos = [dep(`${sha} · EN PRODUCCIÓN`), dep('fedcba987654')];
  pintarVista(doc, armarVista(f, AHORA));
  assert.equal(fila(elementos, 0).frase.textContent, `Despliegue ${sha}`);
  assert.equal(fila(elementos, 0).texto.textContent, '· EN PRODUCCIÓN');
  assert.ok(fila(elementos, 0).texto.clases.has('en-produccion'));
  assert.equal(fila(elementos, 1).texto.textContent, '');
  assert.equal(fila(elementos, 1).texto.clases.has('en-produccion'), false);
  assert.equal(fila(elementos, 0).boton.disabled, true);
});
