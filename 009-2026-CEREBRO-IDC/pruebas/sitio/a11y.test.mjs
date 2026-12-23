// @ts-check
/**
 * Arreglos del a11y-architect sobre el grafo (A1, A2, M1 a M4): región viva solo con el estado, orden del foco,
 * cajas ocultas hasta el primer pintado, contenido de atrás inerte con el panel abierto, foco que vuelve a un
 * sitio enfocable y mensajes anunciados en corto.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { crearDocFalso } from './doc-falso.mjs';
import { dibujarGrafo } from '../../sitio/app/grafo-dibujo.mjs';
import { pintarGrafo, vaciarGrafo } from '../../sitio/app/grafo-pintar.mjs';
import { pintarVista, pintarSinFoto } from '../../sitio/app/pintar.mjs';
import { armarVista } from '../../sitio/app/vista.mjs';
import { abrirPanel, cerrarPanel } from '../../sitio/app/panel.mjs';
import { armarGrafo } from '../../sitio/app/grafo-modelo.mjs';
import { leerGenerada } from '../../sitio/app/hora.mjs';
import { fotoGrafo, AHORA_MS, evento } from './foto-grafo.mjs';

const HTML = readFileSync(new URL('../../sitio/index.html', import.meta.url), 'utf8');

/** @param {(f: Record<string, any>) => void} [cambio] @param {boolean} [apagado] */
function modelo(cambio, apagado = false) {
  const foto = fotoGrafo(cambio);
  return armarGrafo({ foto, ahoraMs: AHORA_MS, generadaMs: /** @type {any} */ (leerGenerada(foto.generada)).epocaMs, apagado });
}
function entorno() {
  const base = crearDocFalso();
  dibujarGrafo(base.doc);
  const trazo = { getTotalLength: () => 40, getPointAtLength: (/** @type {number} */ d) => ({ x: d, y: 0 }) };
  const opciones = { reducir: false, raf: () => {}, camino: () => trazo };
  const cajas = () => base.creados.filter((c) => /** @type {any} */ (c).etiqueta === 'g');
  const zonas = () => base.creados.filter((c) => c.clases.has('zona'));
  return { ...base, opciones, cajas, zonas };
}
const mensaje = (/** @type {string} */ de, /** @type {string} */ para, /** @type {string} */ texto, hora = '10:20') => evento({ hora, tipo: 'MENSAJE', de, para, texto });

// ---------- A1 ----------
test('A1: el HTML separa la región viva (solo el estado, polite) del texto de la barra; el aviso de carga y error sigue como status', () => {
  assert.match(HTML, /<div class="sr" id="estado-vivo" aria-live="polite"><\/div>/);
  const barra = /<div class="barra">([\s\S]*?)\n<\/div>\n<a class="saltar"/.exec(HTML)?.[1] ?? '';
  assert.ok(barra.includes('id="barra-estado"') && !barra.includes('id="estado-vivo"'), 'N6: la región del estado salió de #fondo');
  const status = /<div role="status">([\s\S]*?)<\/div>/.exec(barra)?.[1] ?? '';
  assert.ok(status.includes('id="aviso-cargando"') && status.includes('id="aviso-error"'));
  assert.equal(status.includes('barra-estado'), false, 'la hora de la barra no está en una región viva');
  assert.equal(/class="barra"[^>]*role="status"|role="status"[^>]*class="barra"/.test(HTML), false);
});

test('A1: la región viva lleva SOLO el estado y se escribe únicamente cuando el estado cambia', () => {
  const { doc, elementos, escrituras } = crearDocFalso();
  const foto = () => JSON.parse(readFileSync(new URL('./foto-pagina.ficticio.json', import.meta.url), 'utf8'));
  pintarVista(doc, armarVista(foto(), AHORA_MS));
  assert.equal(elementos.get('estado-vivo')?.textContent, 'EN VIVO');
  const otraHora = foto();
  otraHora.generada = '2026-12-17T10:21-05:00';
  pintarVista(doc, armarVista(otraHora, AHORA_MS));
  assert.equal(elementos.get('barra-estado')?.textContent, 'EN VIVO · foto 10:21', 'la barra sí cambia de hora');
  assert.equal(escrituras.filter((e) => e === 'EN VIVO').length, 1, 'pero el estado no se vuelve a escribir');
  pintarVista(doc, armarVista(foto(), AHORA_MS + 3600000));
  assert.equal(elementos.get('estado-vivo')?.textContent, 'SIN DATOS');
});

test('A1: sin foto (error) la región dice SIN DATOS; en «cargando» queda vacía', () => {
  const { doc, elementos } = crearDocFalso();
  pintarSinFoto(doc, 'cargando');
  assert.equal(elementos.get('estado-vivo')?.textContent, '');
  pintarSinFoto(doc, 'error');
  assert.equal(elementos.get('estado-vivo')?.textContent, 'SIN DATOS');
});

// ---------- A2 ----------
/** Primer y menor valor de y de un trazo SVG de líneas (M, V, H). @param {string} d */
function yMinima(d) {
  let y = Infinity;
  for (const m of d.matchAll(/([MVH])(-?[\d.]+)(?: (-?[\d.]+))?/g)) {
    if (m[1] === 'M') y = Math.min(y, Number(m[3]));
    if (m[1] === 'V') y = Math.min(y, Number(m[2]));
  }
  return y;
}

test('A2: las zonas de las líneas van AL FINAL del SVG, después de las 19 cajas, de arriba abajo', () => {
  const e = entorno();
  const hijos = e.doc.getElementById('grafo').hijos.map((/** @type {any} */ h) => (h.clases.has('caja') ? 'caja' : h.clases.has('zona') ? 'zona' : h.clases.has('toque-linea') ? 'toque' : 'linea'));
  assert.equal(hijos.length, 22 + 22 + 19 + 22);
  assert.deepEqual(hijos, [...Array(22).fill('linea'), ...Array(22).fill('toque'), ...Array(19).fill('caja'), ...Array(22).fill('zona')]);
  const tops = e.zonas().map((z) => yMinima(z.atributos.d));
  assert.deepEqual(tops, [...tops].sort((a, b) => a - b), 'de arriba abajo');
});

test('A2: un enlace «Saltar al flujo de mensajes» va antes del mapa y lleva a la lista', () => {
  assert.match(HTML, /<a class="saltar" href="#flujo-boton">Saltar al flujo de mensajes<\/a>\n<section class="mapa" id="mapa"/);
  assert.match(HTML, /<section class="consola" id="consola" tabindex="-1" aria-label="Consola de eventos">/);
  assert.match(HTML, /<section class="mapa" id="mapa" tabindex="-1" aria-label="Mapa del flujo">/, '#mapa recibe el foco si el origen desaparece (M3)');
});

// ---------- M1 ----------
test('M1: las cajas nacen ocultas y fuera del foco; el primer pintado las muestra; sin foto vuelven a ocultarse', () => {
  const e = entorno();
  assert.equal(e.cajas().length, 19);
  for (const g of e.cajas()) assert.deepEqual([g.atributos['aria-hidden'], g.atributos.tabindex], ['true', '-1']);
  pintarGrafo(e.doc, modelo(), e.opciones);
  for (const g of e.cajas()) assert.deepEqual([g.atributos['aria-hidden'], g.atributos.tabindex], [undefined, '0']);
  vaciarGrafo(e.doc);
  for (const g of e.cajas()) assert.deepEqual([g.atributos['aria-hidden'], g.atributos.tabindex], ['true', '-1']);
});

// ---------- M2 ----------
test('M2: con la hoja abierta el contenido de atrás es inerte; al cerrar, deja de serlo', () => {
  assert.match(HTML, /<div class="pagina" id="fondo">/);
  const e = entorno();
  pintarGrafo(e.doc, modelo(), e.opciones);
  const fondo = e.elementos.get('fondo');
  assert.equal(fondo?.atributos.inert, undefined);
  e.cajas()[2].disparar('click');
  assert.equal(fondo?.atributos.inert, '');
  assert.equal(e.elementos.get('vivo')?.atributos.inert, undefined, 'la región viva sigue anunciando');
  cerrarPanel(e.doc);
  assert.equal(fondo?.atributos.inert, undefined);
  abrirPanel(e.doc, { titulo: 'x', construir: () => {} }, undefined);
  cerrarPanel(e.doc);
  assert.equal(fondo?.atributos.inert, undefined);
});

// ---------- M3 ----------
test('M3: si el origen del foco ya no se puede enfocar, el foco vuelve a la caja de origen y, si tampoco, a #mapa', () => {
  const e = entorno();
  const lit = modelo((f) => { f.eventos.unshift(mensaje('lider', 'fabrica_cerebro', 'ahora')); });
  pintarGrafo(e.doc, lit, e.opciones);
  const zona = e.zonas().find((z) => z.clases.has('viva'));
  assert.ok(zona !== undefined);
  const toque = [...dibujarGrafo(e.doc).lineas.values()].find((l) => l.zona === zona).toque;
  toque.disparar('click');
  // la línea se apaga (pasan los 5 minutos): su zona sale del foco
  pintarGrafo(e.doc, modelo(undefined, true), e.opciones);
  assert.equal(zona.atributos.tabindex, undefined);
  const lider = e.cajas()[2];
  const antes = lider.enfocado ?? 0;
  cerrarPanel(e.doc);
  assert.equal((lider.enfocado ?? 0) - antes, 1, 'el foco vuelve a la caja de origen de la línea');
  // sin foto: ni la zona ni la caja son enfocables → #mapa
  toque.disparar('click');
  pintarGrafo(e.doc, lit, e.opciones);
  toque.disparar('click');
  vaciarGrafo(e.doc);
  const mapa = e.elementos.get('mapa');
  const previo = mapa?.enfocado ?? 0;
  cerrarPanel(e.doc);
  assert.equal((mapa?.enfocado ?? 0) - previo, 1, 'el foco va a #mapa');
});

test('M3: si el origen sigue enfocable, el foco vuelve a él', () => {
  const e = entorno();
  pintarGrafo(e.doc, modelo(), e.opciones);
  const caja = e.cajas()[3];
  caja.disparar('click');
  const antes = caja.enfocado ?? 0;
  cerrarPanel(e.doc);
  assert.equal((caja.enfocado ?? 0) - antes, 1);
});

// ---------- M4 ----------
test('M4: la región viva del grafo dice solo «De → Para»: un mensaje, sin hora ni texto', () => {
  const e = entorno();
  pintarGrafo(e.doc, modelo(), e.opciones);
  pintarGrafo(e.doc, modelo((f) => { f.eventos.unshift(mensaje('lider', 'ceo_idc', 'texto largo que no se anuncia')); }), e.opciones);
  assert.equal(e.elementos.get('vivo')?.textContent, 'Mensaje nuevo: Líder de Fábrica → CEO IDC');
});

test('M4: con más de 3 mensajes nuevos anuncia 3 y «y N más»', () => {
  const e = entorno();
  pintarGrafo(e.doc, modelo(), e.opciones);
  const cinco = [
    mensaje('lider', 'ceo_idc', 'a', '10:20'), mensaje('ceo_idc', 'lider', 'b', '10:19'), mensaje('lider', 'fabrica_pi', 'c', '10:18'),
    mensaje('fabrica_pi', 'lider', 'd', '10:17'), mensaje('lider', 'fabrica_inv', 'e', '10:16'),
  ];
  pintarGrafo(e.doc, modelo((f) => { f.eventos.unshift(...cinco); }), e.opciones);
  const dicho = e.elementos.get('vivo')?.textContent ?? '';
  assert.equal(dicho.split('→').length - 1, 3, dicho);
  assert.match(dicho, /; y 2 más$/);
  assert.equal(dicho.includes('10:'), false);
});

test('toque: la capa de toque (debajo de las cajas) no se enfoca; el clic abre la línea; la capa de foco no recibe toques', () => {
  const e = entorno();
  const lit = modelo((f) => { f.eventos.unshift(mensaje('lider', 'fabrica_cerebro', 'ahora')); });
  pintarGrafo(e.doc, lit, e.opciones);
  const toques = e.creados.filter((c) => c.clases.has('toque-linea'));
  assert.equal(toques.length, 22);
  for (const t of toques) assert.equal(t.atributos.tabindex, undefined);
  const vivos = toques.filter((t) => t.clases.has('viva'));
  assert.ok(vivos.length >= 1 && vivos.length === e.zonas().filter((z) => z.clases.has('viva')).length);
  vivos[0].disparar('click');
  assert.equal(e.elementos.get('hoja')?.clases.has('abierta'), true);
  pintarGrafo(e.doc, modelo(undefined, true), e.opciones);
  assert.equal(toques.filter((t) => t.clases.has('viva')).length, 0);
});

// ---------- N3 y N6 ----------
test('N3: si la página pasa a sin datos con el panel abierto, el foco queda en el título de la página, no en body', () => {
  assert.match(HTML, /<h1 class="valor" id="titulo-pagina" tabindex="-1">/);
  const e = entorno();
  pintarGrafo(e.doc, modelo(), e.opciones);
  e.cajas()[2].disparar('click');
  const titulo = e.elementos.get('titulo-pagina');
  const antes = titulo?.enfocado ?? 0;
  pintarSinFoto(e.doc, 'error');
  assert.equal(e.elementos.get('hoja')?.clases.has('abierta'), false);
  assert.equal(titulo?.enfocado, antes + 1);
});

test('N6: con la hoja abierta, #estado-vivo no está inerte y recibe el estado', () => {
  const e = entorno();
  pintarGrafo(e.doc, modelo(), e.opciones);
  e.cajas()[2].disparar('click');
  assert.equal(e.elementos.get('fondo')?.atributos.inert, '');
  const vivo = e.elementos.get('estado-vivo');
  assert.equal(vivo?.atributos.inert, undefined);
  assert.ok(HTML.indexOf('id="estado-vivo"') > HTML.indexOf('id="pie-1"'), 'va después del pie, o sea fuera de #fondo');
  const foto = () => JSON.parse(readFileSync(new URL('./foto-pagina.ficticio.json', import.meta.url), 'utf8'));
  pintarVista(e.doc, armarVista(foto(), AHORA_MS));
  assert.equal(vivo?.textContent, 'EN VIVO');
});
