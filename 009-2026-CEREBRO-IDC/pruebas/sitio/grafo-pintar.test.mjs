// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearDocFalso } from './doc-falso.mjs';
import { dibujarGrafo } from '../../sitio/app/grafo-dibujo.mjs';
import { pintarGrafo, reajustarGrafo } from '../../sitio/app/grafo-pintar.mjs';
import { instalarEscape } from '../../sitio/app/pintar.mjs';
import { armarGrafo } from '../../sitio/app/grafo-modelo.mjs';
import { leerGenerada } from '../../sitio/app/hora.mjs';
import { fotoGrafo, AHORA_MS, evento } from './foto-grafo.mjs';

/** @param {(f: Record<string, any>) => void} [cambio] @param {boolean} [apagado] */
function modelo(cambio, apagado = false) {
  const foto = fotoGrafo(cambio);
  return armarGrafo({ foto, ahoraMs: AHORA_MS, generadaMs: /** @type {any} */ (leerGenerada(foto.generada)).epocaMs, apagado });
}
/** Entorno: documento falso con el grafo dibujado, raf manual y camino de trazos falsos. */
function entorno() {
  const base = crearDocFalso();
  dibujarGrafo(base.doc);
  /** @type {Array<(t: number) => void>} */ const cola = [];
  const trazo = { getTotalLength: () => 40, getPointAtLength: (/** @type {number} */ d) => ({ x: d, y: 0 }) };
  const opciones = { reducir: false, raf: (/** @type {(t: number) => void} */ f) => { cola.push(f); }, camino: () => trazo };
  const puntos = () => base.creados.filter((e) => /** @type {any} */ (e).etiqueta === 'circle');
  return { ...base, cola, opciones, puntos };
}
const cajaG = (/** @type {any} */ e, /** @type {string} */ id) => e.creados.filter((c) => c.etiqueta === 'g')[['mision', 'ceo_idc', 'lider', 'fabrica_pi', 'fabrica_inv', 'fabrica_cerebro', 'desarrollo_pi', 'desarrollo_inv', 'desarrollo_cerebro', 'bandeja', 'auditoria', 'parte_diario', 'github', 'telegram', 'google_mcp', 'direccion', 'produccion', 'vps', 'cloudflare'].indexOf(id)];

test('dibujarGrafo: 19 cajas (botones con foco) y 22 líneas con su zona táctil, una sola vez', () => {
  const e = entorno();
  const gs = e.creados.filter((c) => /** @type {any} */ (c).etiqueta === 'g');
  assert.equal(gs.length, 19);
  assert.ok(gs.every((g) => g.atributos.role === 'button' && g.atributos.tabindex === '-1' && g.atributos['aria-hidden'] === 'true'), 'nacen ocultas y fuera del foco (M1)');
  const paths = e.creados.filter((c) => /** @type {any} */ (c).etiqueta === 'path' && c.atributos.d?.startsWith('M') && c.atributos['aria-hidden'] === 'true' && !c.clases.has('icono'));
  assert.equal(paths.length, 66, '22 trazos, 22 capas de toque y 22 zonas de foco');
  assert.equal(e.creados.filter((c) => c.clases.has('zona')).length, 22);
  dibujarGrafo(e.doc);
  assert.equal(e.creados.filter((c) => /** @type {any} */ (c).etiqueta === 'g').length, 19, 'no se vuelve a dibujar');
});

test('pintarGrafo: escribe nombre, estado y línea 2 de cada caja con textContent, y el nombre accesible', () => {
  const e = entorno();
  pintarGrafo(e.doc, modelo(), e.opciones);
  const textos = e.creados.filter((c) => /** @type {any} */ (c).etiqueta === 'text' || /** @type {any} */ (c).etiqueta === 'tspan').map((c) => c.textContent);
  for (const esperado of ['LÍDER DE FÁBRICA', 'MISIÓN · ESPERAN A DIRECCIÓN · 2', 'TRABAJANDO', 'DECIDE', 'AL DÍA'.slice(0, 0) + 'SANO · 4/4', '12 COMMITS HOY']) {
    assert.ok(textos.some((t) => t.includes(esperado)), esperado);
  }
  assert.ok(textos.some((t) => t.includes('sin dato')), 'las tareas programadas sin monitor dicen «sin dato»');
  assert.match(cajaG(e, 'lider').atributos['aria-label'], /^Líder de Fábrica\. Estado: TRABAJANDO\./);
});

test('una caja con actividad lleva la clase «activa»; sin actividad (o foto vieja), no', () => {
  const e = entorno();
  pintarGrafo(e.doc, modelo(), e.opciones);
  assert.equal(cajaG(e, 'desarrollo_cerebro').clases.has('activa'), true);
  assert.equal(cajaG(e, 'fabrica_pi').clases.has('activa'), false);
  pintarGrafo(e.doc, modelo(undefined, true), { ...e.opciones, vieja: true });
  assert.equal(cajaG(e, 'desarrollo_cerebro').clases.has('activa'), false);
});

test('líneas encendidas: nivel de brillo en el trazo y zona táctil enfocable con su nombre; las apagadas, sin nada', () => {
  const e = entorno();
  pintarGrafo(e.doc, modelo(), e.opciones);
  const zonas = e.creados.filter((c) => c.clases.has('zona'));
  const vivas = zonas.filter((z) => z.clases.has('viva'));
  assert.ok(vivas.length >= 3);
  for (const z of vivas) {
    assert.equal(z.atributos.tabindex, '0');
    assert.equal(z.atributos.role, 'button');
    assert.match(z.atributos['aria-label'], /^Línea encendida: .* → .*, \d\d:\d\d\. Abrir mensaje\.$/);
  }
  const apagadas = zonas.filter((z) => !z.clases.has('viva'));
  assert.ok(apagadas.length > 0 && apagadas.every((z) => z.atributos.tabindex === undefined && z.atributos['aria-hidden'] === 'true'));
  const niveles = e.creados.filter((c) => c.clases.has('nivel-1') || c.clases.has('nivel-2') || c.clases.has('nivel-3'));
  assert.equal(niveles.length, vivas.length);
  pintarGrafo(e.doc, modelo((f) => { f.eventos = []; }), e.opciones);
  assert.equal(zonas.filter((z) => z.clases.has('viva')).length, 0);
  assert.equal(e.creados.filter((c) => c.clases.has('nivel-1') || c.clases.has('nivel-2') || c.clases.has('nivel-3')).length, 0);
});

test('tocar una caja abre su panel; Esc lo cierra y devuelve el foco; un solo panel abierto', () => {
  const e = entorno();
  instalarEscape(e.doc);
  pintarGrafo(e.doc, modelo(), e.opciones);
  const hoja = e.elementos.get('hoja');
  const lider = cajaG(e, 'lider');
  lider.disparar('click');
  assert.equal(hoja?.clases.has('abierta'), true);
  assert.equal(e.elementos.get('hoja-titulo')?.textContent, 'LÍDER DE FÁBRICA');
  const hs = e.elementos.get('hoja-cuerpo')?.hijos ?? [];
  assert.equal(hs[0]?.etiqueta, 'dl', 'las filas van primero, en una lista de definición');
  assert.equal(hs.filter((h) => h.etiqueta === 'dl').length, 1, 'exactamente un dl');
  assert.deepEqual(hs.map((h) => h.etiqueta), ['dl', 'h4', 'ul']);
  cajaG(e, 'github').disparar('keydown', { key: 'Enter', preventDefault() {} });
  assert.equal(e.elementos.get('hoja-titulo')?.textContent, 'GITHUB · CI', 'el nuevo reemplaza al anterior');
  e.doc.disparar('keydown', { key: 'Escape' });
  assert.equal(hoja?.clases.has('abierta'), false);
  assert.ok((cajaG(e, 'github').enfocado ?? 0) >= 1, 'el foco vuelve a la caja que lo abrió');
  e.doc.disparar('keydown', { key: 'Escape' });
  assert.equal(hoja?.clases.has('abierta'), false);
});

test('tocar una línea encendida muestra «{de} → {para} · {hh:mm} · SESIÓN», sin el texto del mensaje', () => {
  const e = entorno();
  pintarGrafo(e.doc, modelo(), e.opciones);
  const viva = e.creados.filter((c) => c.clases.has('viva') && /Fábrica Cerebro, 10:19/.test(c.atributos['aria-label']))[0];
  [...dibujarGrafo(e.doc).lineas.values()].find((l) => l.zona === viva).toque.disparar('click'); // el toque va por su capa, no por la de foco
  assert.match(e.elementos.get('hoja-titulo')?.textContent ?? '', /^Líder de Fábrica → Fábrica Cerebro · 10:19 · SESIÓN$/);
  const dentro = JSON.stringify(e.elementos.get('hoja-cuerpo')?.hijos.map((h) => h.hijos.map((x) => x.textContent)));
  assert.doesNotMatch(dentro, /Capturas|Dirección pide/, 'el texto del mensaje no se muestra');
  assert.match(dentro, /Línea directa: Líder de Fábrica → Fábrica Cerebro · 1 tramo/);
});

test('animación: la primera lectura no anima; una lectura con un mensaje nuevo anima solo ese, una vez', () => {
  const e = entorno();
  pintarGrafo(e.doc, modelo(), e.opciones);
  assert.equal(e.puntos().length, 0, 'recargar no reanima lo ya visto');
  assert.equal(e.cola.length, 0);
  pintarGrafo(e.doc, modelo(), e.opciones);
  assert.equal(e.puntos().length, 0, 'la misma foto otra vez: nada nuevo');
  const nuevo = evento({ hora: '10:20', tipo: 'MENSAJE', de: 'lider', para: 'ceo_idc', texto: 'mensaje del lote nuevo' });
  pintarGrafo(e.doc, modelo((f) => { f.eventos.unshift(nuevo); }), e.opciones);
  assert.equal(e.puntos().length, 1);
  assert.equal(e.cola.length, 1);
  pintarGrafo(e.doc, modelo((f) => { f.eventos.unshift(nuevo); }), e.opciones);
  assert.equal(e.puntos().length, 1, 'repintar (cada segundo con la conexión en vivo) no repite el punto');
});

test('animación: con movimiento reducido no hay punto; con la foto vieja tampoco', () => {
  const e = entorno();
  pintarGrafo(e.doc, modelo(), e.opciones);
  const nuevo = evento({ hora: '10:20', tipo: 'MENSAJE', de: 'lider', para: 'ceo_idc', texto: 'nuevo' });
  pintarGrafo(e.doc, modelo((f) => { f.eventos.unshift(nuevo); }), { ...e.opciones, reducir: true });
  assert.equal(e.puntos().length, 0);
  const otro = evento({ hora: '10:20', tipo: 'MENSAJE', de: 'ceo_idc', para: 'lider', texto: 'otro' });
  pintarGrafo(e.doc, modelo((f) => { f.eventos.unshift(otro); }, true), { ...e.opciones, vieja: true });
  assert.equal(e.puntos().length, 0);
});

test('región aria-live: anuncia los mensajes nuevos del lote y nada en la primera lectura', () => {
  const e = entorno();
  pintarGrafo(e.doc, modelo(), e.opciones);
  assert.equal(e.elementos.get('vivo')?.textContent, '');
  pintarGrafo(e.doc, modelo((f) => { f.eventos.unshift(evento({ hora: '10:20', tipo: 'MENSAJE', de: 'lider', para: 'ceo_idc', texto: 'hola nuevo' })); }), e.opciones);
  assert.equal(e.elementos.get('vivo')?.textContent, 'Mensaje nuevo: Líder de Fábrica → CEO IDC');
});

test('privacidad: un texto con etiquetas, comillas y & en ultima_texto no se pinta ni crea nodos (la caja dice solo «última actividad»)', () => {
  const e = entorno();
  const t = '<img src=x onerror=1> & "q"';
  pintarGrafo(e.doc, modelo((f) => { f.nodos.lider.ultima_texto = t; }), e.opciones);
  assert.equal(e.creados.some((c) => c.textContent.includes('onerror')), false);
  assert.ok(e.creados.some((c) => c.textContent.includes('última actividad')));
  assert.equal(e.creados.some((c) => /** @type {any} */ (c).etiqueta === 'img'), false);
});

test('recorte de la línea 2 con «…» cuando no cabe (medida inyectada) y se reajusta al cambiar el ancho', () => {
  const e = entorno();
  /** @param {any} el @returns {number} */
  const letras = (el) => el.textContent.length + el.hijos.reduce((/** @type {number} */ a, /** @type {any} */ h) => a + letras(h), 0);
  const medir = (/** @type {any} */ el) => letras(el) * 5;
  for (const c of e.creados) if (/** @type {any} */ (c).etiqueta === 'text') c.getComputedTextLength = () => medir(c);
  pintarGrafo(e.doc, modelo(), e.opciones);
  const textos = e.creados.filter((c) => c.clases.has('accion'));
  assert.ok(textos.some((t) => t.hijos.some((h) => h.textContent.endsWith('…')) || t.textContent.endsWith('…')));
  assert.ok(textos.every((t) => medir(t) <= 282), 'ninguna línea 2 pasa del ancho de su caja');
  assert.ok(textos.filter((t) => t.atributos['text-anchor'] === 'middle' && t.hijos.length === 0).every((t) => medir(t) <= 96), 'las de la rama, laterales y desarrollos caben en su caja angosta');
  reajustarGrafo(e.doc);
});

/** Mide cada `text` como 5 unidades por letra (incluye sus tramos). */
function conMedida(/** @type {any} */ e) {
  const letras = (/** @type {any} */ el) => el.textContent.length + el.hijos.reduce((/** @type {number} */ a, /** @type {any} */ h) => a + letras(h), 0);
  for (const c of e.creados) if (/** @type {any} */ (c).etiqueta === 'text') c.getComputedTextLength = () => letras(c) * 5;
}
const tspans = (/** @type {any} */ e, /** @type {string} */ id) => cajaG(e, id).hijos.filter((h) => h.etiqueta === 'text' && h.clases.has('accion'))[0].hijos;

test('rama: la línea 2 de fábricas y desarrollos va en DOS renglones, con la edad abreviada al principio', () => {
  const e = entorno();
  conMedida(e);
  pintarGrafo(e.doc, modelo(), e.opciones);
  const [uno, dos] = tspans(e, 'desarrollo_cerebro');
  assert.equal(uno.textContent, '2m · última');
  assert.equal(dos.textContent, 'actividad 10:20', 'el texto corto cabe en dos renglones sin «…»');
  assert.equal(dos.atributos.dy, '10.5');
  const [fa, fb] = tspans(e, 'fabrica_cerebro');
  assert.equal(fa.textContent, '20m · última');
  assert.equal(fb.textContent, 'actividad 10:02');
  const [sin, sin2] = tspans(e, 'fabrica_pi');
  assert.equal(`${sin.textContent} ${sin2.textContent}`, 'sin acción registrada', 'sin antigüedad no se inventa una');
});

test('las demás cajas llevan también la edad abreviada al principio de su línea 2', () => {
  const e = entorno();
  conMedida(e);
  pintarGrafo(e.doc, modelo(), e.opciones);
  const cola = (/** @type {string} */ id) => cajaG(e, id).hijos.filter((h) => h.etiqueta === 'text' && h.clases.has('accion'))[0].hijos[1].textContent;
  assert.ok(cola('ceo_idc').startsWith(' · 6m · '), cola('ceo_idc'));
  assert.ok(cola('github').startsWith(' · 5m · '), cola('github'));
});

test('N1: la zona de foco de una línea encendida abre el panel con «click» (lector de pantalla), sin pasar por el toque', () => {
  const e = entorno();
  pintarGrafo(e.doc, modelo(), e.opciones);
  const viva = e.creados.filter((c) => c.clases.has('zona') && c.clases.has('viva'))[0];
  assert.ok(viva !== undefined);
  assert.equal(e.elementos.get('hoja')?.clases.has('abierta'), false);
  viva.disparar('click');
  assert.equal(e.elementos.get('hoja')?.clases.has('abierta'), true);
  assert.match(e.elementos.get('hoja-titulo')?.textContent ?? '', /→/);
});

test('N1: el «click» sobre una zona apagada no abre nada', () => {
  const e = entorno();
  pintarGrafo(e.doc, modelo(), e.opciones);
  const apagada = e.creados.filter((c) => c.clases.has('zona') && !c.clases.has('viva'))[0];
  assert.ok(apagada !== undefined);
  apagada.disparar('click');
  assert.equal(e.elementos.get('hoja')?.clases.has('abierta'), false);
  assert.equal(e.elementos.get('hoja-titulo')?.textContent, '');
});
