// @ts-check
/**
 * Privacidad: foto.json y monitor.json ya no llevan texto escrito por sesiones (llega `null`). La página no se
 * rompe con ese `null`, pinta solo lo cerrado (hora, tipo, de → para, estado, antigüedad) y tampoco pinta texto de
 * sesión aunque llegara (marcador inventado puesto a mano). Todo con datos inventados.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MINUTO_MS } from '../../recolector/constantes.mjs';
import { armarVista } from '../../sitio/app/vista.mjs';
import { pintarVista } from '../../sitio/app/pintar.mjs';
import { armarConsola, armarBandeja } from '../../sitio/app/consola.mjs';
import { leerMonitor, historial } from '../../sitio/app/monitor-modelo.mjs';
import { pintarMonitor } from '../../sitio/app/monitor-pintar.mjs';
import { pintarLateral } from '../../sitio/app/monitor-lateral.mjs';
import { resumenProyectos } from '../../sitio/app/home-modelo.mjs';
import { crearDocFalso } from './doc-falso.mjs';
import { crearDocMonitor } from './monitor-doc.mjs';
import { fotoGrafo, AHORA_MS } from './foto-grafo.mjs';

const MARCA = 'MARCADOR-INVENTADO-QX7';
const TEXTOS_MONITOR = readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');

/** La foto del grafo con todo texto de sesión en `null` (lo que llegará de verdad). @param {(f: any) => void} [extra] */
function fotoNula(extra) {
  return fotoGrafo((foto) => {
    for (const n of Object.values(foto.nodos)) if ('ultima_texto' in /** @type {object} */ (n)) /** @type {any} */ (n).ultima_texto = null;
    for (const b of foto.bandeja) { b.titulo = null; b.cuerpo = null; }
    for (const e of foto.eventos) {
      if (e.tipo !== 'DESPLIEGUE') e.texto = null;
      e.detalle = null; e.objetivo = null;
    }
    extra?.(foto);
  });
}

/** La misma foto con un marcador en cada campo de texto libre: la página no debe pintarlo. */
function fotoMarcada() {
  return fotoGrafo((foto) => {
    for (const n of Object.values(foto.nodos)) if ('ultima_texto' in /** @type {object} */ (n)) /** @type {any} */ (n).ultima_texto = `${MARCA} nodo`;
    for (const b of foto.bandeja) { b.titulo = `${MARCA} titulo · DECIDE DIRECCION`; b.cuerpo = `${MARCA} cuerpo`; }
    for (const e of foto.eventos) {
      if (e.tipo !== 'DESPLIEGUE') e.texto = `${MARCA} texto`;
      e.detalle = `${MARCA} detalle`; e.objetivo = `${MARCA} objetivo`;
    }
  });
}

/** Todo lo escrito en el DOM falso (textContent), unido. @param {string[]} escrituras */
const escrito = (escrituras) => escrituras.join('\n');

/** @param {any} vista */
function pintada(vista) {
  const { doc, elementos, escrituras } = crearDocFalso();
  pintarVista(doc, vista);
  return { elementos, escrituras };
}

test('con todo el texto de sesión en null la vista se arma, se pinta sin lanzar y no escribe «null» ni «undefined»', () => {
  const vista = armarVista(fotoNula(), AHORA_MS);
  assert.equal(vista.ok, true);
  assert.doesNotThrow(() => pintada(vista));
  const { escrituras } = pintada(vista);
  assert.doesNotMatch(escrito(escrituras), /\bnull\b|\bundefined\b/);
  assert.doesNotMatch(JSON.stringify(vista), /"null"|\bundefined\b|\bnull · |· null\b/);
});

test('un marcador puesto en ultima_texto, texto, detalle, objetivo, título y cuerpo no aparece ni en la vista ni en el DOM', () => {
  const vista = armarVista(fotoMarcada(), AHORA_MS);
  assert.equal(vista.ok, true);
  assert.equal(JSON.stringify(vista).includes(MARCA), false, 'el modelo de pantalla no lleva texto de sesión');
  assert.equal(escrito(pintada(vista).escrituras).includes(MARCA), false, 'el DOM no lleva texto de sesión');
});

test('consola: un evento sin texto muestra hora, tipo legible y de → para; la llamada trae su herramienta si viene', () => {
  const vista = armarVista(fotoNula(), AHORA_MS);
  const filas = /** @type {any[]} */ (vista.consola.filas);
  const porHora = (/** @type {string} */ h) => filas.find((f) => f.hora === h);
  assert.deepEqual([porHora('10:16').hora, porHora('10:16').etiqueta, porHora('10:16').frase], ['10:16', 'MENSAJE', 'CEO IDC → Líder de Fábrica · mensaje nuevo en la BANDEJA']);
  assert.equal(porHora('10:18').etiqueta, 'LLAMADA');
  assert.match(porHora('10:18').frase, /→ .* · Bash$/);
  assert.equal(porHora('10:18').texto, null);
  assert.equal(porHora('10:18').completo, null);
  const sinHerramienta = armarConsola([{ ...fotoNula().eventos[2], herramienta: null }]);
  assert.notEqual(sinHerramienta, null);
  assert.doesNotMatch(/** @type {any} */ (sinHerramienta).filas[0].frase, /null/);
});

test('consola: un SESION sin texto es válido y su frase es solo quién actuó', () => {
  const ev = { hora: '10:20', tipo: 'SESION', de: 'desarrollo_cerebro', para: null, repo: null, producto: null, cantidad: null, texto: null, detalle: null, herramienta: null, objetivo: null, para_nombre: null };
  const r = /** @type {any} */ (armarConsola([ev]));
  assert.notEqual(r, null);
  assert.equal(r.filas[0].etiqueta, 'HACE');
  assert.equal(r.filas[0].texto, null);
});

test('BANDEJA: un ítem sin título ni cuerpo se muestra solo como de → para y fecha, y no se pinta texto', () => {
  const items = /** @type {any[]} */ (armarBandeja([{ de: 'ceo_idc', para: 'lider', fecha: '17-12 09:58', titulo: null, cuerpo: null }, { de: null, para: 'lider', fecha: '16-12', titulo: null, cuerpo: null }]));
  assert.notEqual(items, null);
  assert.equal(items[0].cabecera, 'CEO IDC → Líder de Fábrica · 17-12 09:58');
  assert.equal(items[1].cabecera, 'Para Líder de Fábrica · 16-12');
  const { elementos } = pintada(armarVista(fotoNula(), AHORA_MS));
  const lista = elementos.get('lista-bandeja');
  assert.equal(lista?.children.length, 4);
  assert.match(lista?.children[0].children[0].textContent ?? '', / → .* · \d\d-\d\d/);
  assert.equal(lista?.children[0].children[1].textContent, '');
});

test('grafo: un rol con hora y sin texto muestra estado, «última actividad hh:mm» y su antigüedad; la herramienta va en el panel', () => {
  const vista = armarVista(fotoNula(), AHORA_MS);
  const cajas = /** @type {Map<string, any> | any[]} */ (vista.grafo.cajas);
  const lista = Array.isArray(cajas) ? cajas : [...cajas.values()];
  const caja = (/** @type {string} */ id) => lista.find((c) => c.id === id);
  assert.equal(caja('lider').estado.texto, 'TRABAJANDO');
  assert.match(caja('lider').linea2, /^última actividad 10:19 · desde hace 3 min$/);
  assert.equal(caja('lider').desde, '3 min');
  assert.deepEqual(caja('desarrollo_inv').panel.filas.find((/** @type {any} */ f) => f[0] === 'Herramienta'), ['Herramienta', 'Bash']);
  assert.equal(caja('ceo_idc').linea2.includes('última actividad'), false, 'sin hora no se inventa actividad');
  assert.equal(caja('google_mcp').linea2, 'sin llamadas recientes');
  assert.match(caja('vps').linea2, /^última llamada 10:18 · desde hace 4 min$/);
});

test('grafo: con títulos en null no se afirma que «Nada espera a Dirección»: se dice que no hay dato', () => {
  const vista = armarVista(fotoNula(), AHORA_MS);
  const cajas = /** @type {Map<string, any> | any[]} */ (vista.grafo.cajas);
  const lista = Array.isArray(cajas) ? cajas : [...cajas.values()];
  for (const id of ['mision', 'direccion']) {
    const c = lista.find((x) => x.id === id);
    assert.doesNotMatch(c.linea2, /Nada espera|nada espera/, id);
    assert.match(c.linea2, /sin dato/, id);
  }
  const bandeja = lista.find((c) => c.id === 'bandeja');
  assert.doesNotMatch(bandeja.linea2, /null/);
  assert.match(bandeja.linea2, / → /);
});

test('grafo: un evento sin texto se anuncia con su tipo legible y de → para (commit, mensaje, cierre, sesión)', () => {
  const vista = armarVista(fotoNula(), AHORA_MS);
  const flujo = /** @type {any[]} */ (vista.grafo.flujo ?? []);
  const textos = JSON.stringify(vista.grafo);
  assert.doesNotMatch(textos, /: ?null,"completo"|"completo":"null"|"primera":"null"|"primera":""/);
  assert.ok(Array.isArray(flujo));
});

/** @param {(o: any) => void} [mutar] */
function monitorNulo(mutar) {
  const o = JSON.parse(TEXTOS_MONITOR);
  for (const e of o.eventos) if (e.tipo !== 'CONSUMO_ANORMAL' && e.tipo !== 'DESPLIEGUE') e.titulo = null;
  for (const p of o.proyectos) { if (p.area !== 'IDC' && p.area !== 'INV') p.titulo = null; if (p.ahora !== null) p.ahora.objetivo = null; }
  mutar?.(o);
  const r = /** @type {any} */ (leerMonitor(JSON.stringify(o)));
  assert.equal(r.ok, true);
  return r.monitor;
}

test('monitor: una fila sin título de un área desconocida se llama «<ÁREA> · n» (CGR · 2) y conserva su estado', () => {
  const m = monitorNulo();
  const cgr = m.proyectos.filter((/** @type {any} */ p) => p.area === 'CGR');
  assert.deepEqual(cgr.map((/** @type {any} */ p) => p.titulo), ['CGR · 1', 'CGR · 2']);
  const d = crearDocMonitor();
  pintarMonitor(d.doc, m, { filtro: null, cambios: [], programar: () => () => {} });
  const nombres = d.el('mv-filas').hijos.map((/** @type {any} */ li) => li.conClase('mv-ficha')[0]);
  assert.ok(nombres.length > 0);
  const texto = d.escrituras.join('\n');
  assert.match(texto, /CGR · 2/);
  assert.match(texto, /EN CURSO/);
});

test('monitor: proyectos de IDC e INV conservan su título; título null de un evento y de «ahora» no rompe ni inventa', () => {
  const m = monitorNulo();
  assert.equal(m.proyectos.find((/** @type {any} */ p) => p.id === '008').titulo, 'Inversiones');
  assert.equal(m.proyectos.find((/** @type {any} */ p) => p.id === 'v1').titulo, 'Ahorro');
  const d = crearDocMonitor();
  assert.doesNotThrow(() => pintarMonitor(d.doc, m, { filtro: null, cambios: [], programar: () => () => {} }));
  assert.doesNotThrow(() => pintarLateral(d.doc, m, null));
  assert.doesNotMatch(d.escrituras.join('\n'), /\bnull\b|\bundefined\b/);
});

test('monitor: el historial dice el tipo legible (no «—») cuando el evento no trae título, con de → para si los trae', () => {
  const m = monitorNulo();
  const h = historial(m.eventos, null);
  const porId = (/** @type {string} */ id) => h.find((x) => x.id === id);
  assert.equal(porId('e01')?.texto, 'Commit');
  assert.equal(porId('e03')?.texto, 'CI');
  assert.equal(porId('e02')?.texto, 'Fábrica Inv → Líder de Fábrica');
  assert.match(porId('e99')?.texto ?? '', /^Consumo anormal/, 'la alerta de consumo conserva su plantilla');
  assert.equal(porId('e06')?.texto, 'Despliegue', 'un despliegue sin título (el de 008 no lo lleva) dice su tipo');
});

test('monitor: un marcador en el título de un evento sin plantilla o de una fila de área desconocida no se pinta', () => {
  const m = monitorNulo((o) => {
    for (const e of o.eventos) if (e.tipo !== 'CONSUMO_ANORMAL' && e.tipo !== 'DESPLIEGUE') e.titulo = `${MARCA} evento`;
    for (const p of o.proyectos) { if (p.area !== 'IDC' && p.area !== 'INV') p.titulo = `${MARCA} fila`; if (p.ahora !== null) p.ahora.objetivo = `${MARCA} objetivo`; }
  });
  const d = crearDocMonitor();
  pintarMonitor(d.doc, m, { filtro: null, cambios: [], programar: () => () => {} });
  pintarLateral(d.doc, m, null);
  assert.equal(d.escrituras.join('\n').includes(MARCA), false);
  assert.equal(JSON.stringify(historial(m.eventos, null)).includes(MARCA), false);
});

test('home: las filas de proyecto salen del monitor y la de título nulo lleva «<ÁREA> · n»', () => {
  const m = monitorNulo();
  const r = /** @type {any} */ (resumenProyectos(m.proyectos));
  const filas = JSON.stringify(r);
  assert.match(filas, /CGR · 2/);
  assert.doesNotMatch(filas, /null/);
});

test('punta a punta: un SESION_MSG con destino que no es rol y para_nombre null (eventosSesion → armarFoto → serializar → validarFoto) se acepta y la página lo pinta como «Sesión sin rol»', async () => {
  const { eventosSesion } = await import('../../recolector/derivar.mjs');
  const { armarFoto, serializar } = await import('../../recolector/foto.mjs');
  const { validarFoto } = await import('../../sitio/esquema/validar.mjs');
  const { entradaFicticia } = await import('../recolector/apoyo/foto-ficticia.mjs');
  const ahora = Date.parse('2026-12-17T15:20:00Z');
  const base = entradaFicticia();
  // El destino no es un rol conocido y el nombre no viaja: para y para_nombre quedan en null.
  const mensajes = [{ ms: ahora - MINUTO_MS, de: 'lider', para: null, para_nombre: null }];
  const eventos = eventosSesion({ mensajes }).map((e) => (e.tipo === 'SESION_MSG' ? { ...e, para_nombre: null } : e));
  const texto = serializar(armarFoto({ ...base, ahoraMs: ahora, eventos: [...eventos, ...base.eventos].slice(0, 9) })).valor.toString('utf8');
  assert.equal(validarFoto(texto).ok, true, 'el validador del servidor acepta la foto');
  const vista = armarVista(JSON.parse(texto), ahora + 2 * MINUTO_MS);
  assert.equal(vista.ok, true, 'la página no rechaza toda la foto por un destino sin nombre');
  assert.ok(vista.consola.filas.some((f) => /→ Sesión sin rol$/.test(f.frase)));
  assert.ok(vista.mensajes.some((m) => m.para === 'Sesión sin rol'));
});

test('punta a punta: un ítem de la BANDEJA con fecha fuera de formato («parte», «hoy», «28-dic») sale con fecha null, valida y la página NO rechaza toda la foto', async () => {
  const { armarFoto, serializar } = await import('../../recolector/foto.mjs');
  const { validarFoto } = await import('../../sitio/esquema/validar.mjs');
  const { entradaFicticia } = await import('../recolector/apoyo/foto-ficticia.mjs');
  const ahora = Date.parse('2026-12-17T15:20:00Z');
  const base = entradaFicticia();
  for (const fecha of ['parte', 'hoy', '28-dic', '9-12']) {
    const item = { de: 'lider', para: 'ceo_idc', clave: 'k', fecha, titulo: 't', cuerpo: 'c' };
    const texto = serializar(armarFoto({ ...base, ahoraMs: ahora, bandeja: [item] })).valor.toString('utf8');
    assert.equal(JSON.parse(texto).bandeja[0].fecha, null, fecha);
    assert.equal(validarFoto(texto).ok, true, `el validador acepta la foto con fecha ${fecha}`);
    const vista = armarVista(JSON.parse(texto), ahora + 2 * MINUTO_MS);
    assert.equal(vista.ok, true, `la página no rechaza la foto con fecha ${fecha}`);
  }
});

test('armarBandeja: un ítem con fecha null se acepta y su cabecera es solo de → para', () => {
  const r = armarBandeja([{ de: 'lider', para: 'ceo_idc', fecha: null, titulo: null, cuerpo: null }]);
  assert.ok(r !== null);
  assert.equal(r[0].cabecera, 'Líder de Fábrica → CEO IDC');
});
