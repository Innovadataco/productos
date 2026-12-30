// @ts-check
/** Lógica pura del Mapa vivo (monitor-6): lectura tolerante, etapas, bandas, tira de 24 h, cambios. Datos del fixture inventado. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  leerMonitor, ETAPAS, ESTADOS_PROYECTO, AREAS, columnaEtapa, nodoEtapa, filasRecorrido, bandasPorArea,
  tira24h, historial, cambios, alturaPulso, haceTexto, orbitas, TOPE_MONITOR_BYTES, HORAS_TIRA, sinClasificar, aBogota,
} from '../../sitio/app/monitor-modelo.mjs';
import { MONITOR_VERSION } from '../../sitio/esquema/monitor-esquema.mjs';

const TEXTO = readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
/** @param {(o: any) => void} [mutar] @returns {any} */
const monitor = (mutar) => { const o = JSON.parse(TEXTO); mutar?.(o); const r = leerMonitor(JSON.stringify(o)); assert.equal(r.ok, true); return /** @type {any} */ (r).monitor; };
/** @param {string} id @param {any} m */
const proy = (m, id) => m.proyectos.find((/** @type {any} */ p) => p.id === id);

test('leerMonitor: el fixture es válido y trae 10 proyectos, 9 eventos (uno es CONSUMO_ANORMAL), 3 programadas y 48 de pulso', () => {
  const m = monitor();
  assert.equal(m.proyectos.length, 10);
  assert.equal(m.eventos.length, 9);
  assert.equal(m.programadas.length, 3);
  assert.equal(m.pulso.length, 48);
  assert.deepEqual(m.contadores, { trabajando: 2, trabajandoRoles: ['Líder de Fábrica', 'Desarrollo Cerebro'], enRevision: 1, decideDireccion: 1, agentes: 4 });
});

test('leerMonitor: rechaza texto vacío, no JSON, esquema distinto, proyectos que no es lista, y lo que pasa del tope de 256 KiB', () => {
  for (const malo of ['', 'no es json', '[]', 'null', '{"esquema":"monitor-1","proyectos":[]}', '{"esquema":"monitor-2","proyectos":[]}', '{"esquema":"monitor-3","proyectos":[]}', '{"esquema":"monitor-4","proyectos":[]}', '{"esquema":"monitor-5","proyectos":[]}', '{"esquema":"monitor-6","proyectos":{}}', '{"esquema":"monitor-6"}']) {
    assert.equal(leerMonitor(malo).ok, false, malo);
  }
  assert.equal(leerMonitor(/** @type {any} */ (7)).ok, false);
  assert.equal(TOPE_MONITOR_BYTES, 256 * 2 ** 10);
  assert.equal(leerMonitor('{"esquema":"monitor-6","proyectos":[],"x":"a"}').ok, true, 'control: el mismo cuerpo, corto, sí pasa; lo que lo rechaza abajo es el tope y no el esquema');
  assert.equal(leerMonitor(`{"esquema":"monitor-6","proyectos":[],"x":"${'a'.repeat(TOPE_MONITOR_BYTES)}"}`).ok, false);
});

test('leerMonitor: campos faltantes o null no rompen: el [008] sin título (se llama «IDC · 4»), sin objetivo, sin etapa y sin ahora quedan en valores vacíos explícitos', () => {
  const m = monitor((o) => {
    delete o.proyectos[3].titulo;
    o.proyectos[3].ahora.objetivo = null;
    o.proyectos[4].etapa = null;
    o.proyectos[4].ahora = null;
    delete o.proyectos[5].fecha;
    o.proyectos[6].agentes = 'muchos';
    delete o.ceo_idc;
    delete o.contadores;
    delete o.pulso;
    delete o.eventos;
    delete o.programadas;
  });
  assert.equal(proy(m, '008').titulo, 'IDC · 4', 'sin título no se inventa uno: lleva su área y su orden dentro de ella');
  assert.equal(proy(m, '008').ahora.objetivo, '');
  assert.deepEqual(proy(m, '009').etapa, { valor: null, origen: 'sin_dato', haceMin: null });
  assert.equal(proy(m, '009').ahora, null);
  assert.equal(proy(m, 'i1').fecha, '');
  assert.equal(proy(m, 'i2').agentes, 0);
  assert.equal(m.ceo.estado, 'SIN_DATO');
  assert.deepEqual(m.contadores, { trabajando: null, trabajandoRoles: null, enRevision: null, decideDireccion: null, agentes: null });
  assert.deepEqual(m.pulso, []);
  assert.deepEqual(m.eventos, []);
  assert.equal(m.programadas, null, 'sin la clave `programadas` no hay dato: null, no una lista vacía');
});

test('leerMonitor: un valor fuera de las listas no se finge: etapa inválida pasa a sin dato, origen desconocido es sin_dato, estado desconocido queda null', () => {
  const m = monitor((o) => {
    o.proyectos[3].etapa = { valor: 'VUELA', origen: 'dato' };
    o.proyectos[4].etapa = { valor: 'PLAN', origen: 'magia' };
    o.proyectos[5].estado = 'ROTO';
    o.proyectos.push(null, 5, 'x');
  });
  assert.deepEqual(proy(m, '008').etapa, { valor: null, origen: 'sin_dato', haceMin: null });
  assert.deepEqual(proy(m, '009').etapa, { valor: 'PLAN', origen: 'sin_dato', haceMin: null });
  assert.equal(proy(m, 'i1').estado, null);
  assert.equal(m.proyectos.length, 10, 'las filas que no son objetos se descartan');
});

test('listas del mapa: 5 etapas en orden, 4 estados y 3 áreas', () => {
  assert.deepEqual(ETAPAS.map((e) => e.valor), ['PLAN', 'CONSTRUYE', 'REVISION', 'INTEGRA', 'DESPLIEGUE']);
  assert.deepEqual(ETAPAS.map((e) => e.texto), ['Plan', 'Construye', 'Revisión', 'Integra', 'Despliegue']);
  assert.deepEqual(ESTADOS_PROYECTO.map((e) => e.valor), ['EN_CURSO', 'ESPERA', 'EN_PAUSA', 'CERRADO']);
  assert.deepEqual([...AREAS], ['IDC', 'CGR', 'INV']);
});

test('columnaEtapa: cada etapa tiene su columna 0 a 4 y lo demás es -1', () => {
  assert.deepEqual(['PLAN', 'CONSTRUYE', 'REVISION', 'INTEGRA', 'DESPLIEGUE'].map(columnaEtapa), [0, 1, 2, 3, 4]);
  for (const x of [null, undefined, '', 'plan', 'VUELA', 3, {}, '__proto__', 'constructor']) assert.equal(columnaEtapa(x), -1, String(x));
});

test('nodoEtapa: dato = sólido, inferido = punteado, sin_dato o sin etapa = gris sin posición; en pausa = tenue y sin ficha', () => {
  const m = monitor();
  assert.deepEqual(nodoEtapa(proy(m, '009')), { clase: 'inferido', columna: 2, ficha: true, tenue: false });
  assert.deepEqual(nodoEtapa(proy(m, '008')), { clase: 'inferido', columna: 1, ficha: true, tenue: false });
  assert.deepEqual(nodoEtapa(proy(m, '002')), { clase: 'sin_dato', columna: -1, ficha: false, tenue: true });
  const dato = monitor((o) => { o.proyectos[4].etapa.origen = 'dato'; });
  assert.deepEqual(nodoEtapa(proy(dato, '009')), { clase: 'dato', columna: 2, ficha: true, tenue: false });
  const sd = monitor((o) => { o.proyectos[4].etapa.origen = 'sin_dato'; });
  assert.deepEqual(nodoEtapa(proy(sd, '009')), { clase: 'sin_dato', columna: -1, ficha: false, tenue: false });
  const pausaConEtapa = monitor((o) => { o.proyectos[4].estado = 'EN_PAUSA'; });
  assert.deepEqual(nodoEtapa(proy(pausaConEtapa, '009')), { clase: 'sin_dato', columna: -1, ficha: false, tenue: true });
});

test('filasRecorrido: una fila por proyecto de código ([002] a [009]) por estado y luego por código (en curso primero), y el filtro deja solo el elegido', () => {
  const m = monitor();
  assert.deepEqual(filasRecorrido(m.proyectos, null).map((p) => p.id), ['008', '009', '002', '006', '007'], 'en curso (008, 009) y luego en pausa (002, 006, 007); el orden detallado: monitor6-orden-recorrido.test.mjs');
  assert.deepEqual(filasRecorrido(m.proyectos, '009').map((p) => p.id), ['009']);
  assert.deepEqual(filasRecorrido(m.proyectos, 'i1'), [], 'un proyecto sin código no tiene fila de recorrido');
  assert.deepEqual(filasRecorrido(m.proyectos, 'no-existe'), []);
});

/** 25 filas inventadas: 9 IDC, 8 CGR, 8 INV repartidas en los 4 estados. */
const veinticinco = () => Array.from({ length: 25 }, (_, i) => ({
  id: `p${i}`, codigo: '', area: AREAS[i % 3], titulo: `Fila ${i}`, estado: ESTADOS_PROYECTO[i % 4].valor,
  fecha: `2026-12-${String(1 + (i % 28)).padStart(2, '0')}`, agentes: 0, etapa: { valor: null, origen: 'sin_dato' }, ahora: null,
}));

test('bandasPorArea: 25 filas en 3 bandas por área, cada una en la columna de su estado, sin repetir fila dentro de la columna', () => {
  const bandas = bandasPorArea(veinticinco(), null);
  assert.deepEqual(bandas.map((b) => b.area), ['IDC', 'CGR', 'INV']);
  assert.equal(bandas.reduce((n, b) => n + b.items.length, 0), 25);
  assert.deepEqual(bandas.map((b) => b.items.length), [9, 8, 8]);
  for (const b of bandas) {
    const celdas = b.items.map((it) => `${it.columna}:${it.fila}`);
    assert.equal(new Set(celdas).size, celdas.length, `${b.area}: dos píldoras en la misma celda`);
    for (const it of b.items) assert.equal(it.columna, ESTADOS_PROYECTO.findIndex((e) => e.valor === it.proyecto.estado));
    const maxFila = Math.max(...b.items.map((it) => it.fila));
    assert.equal(b.alto, maxFila + 1);
  }
});

test('bandasPorArea: dentro de una columna va primero la fecha más reciente; fecha vacía al final; banda vacía alto 1; estado null o área ajena no se dibuja', () => {
  const base = [
    { ...veinticinco()[0], id: 'a', area: 'IDC', estado: 'EN_CURSO', fecha: '2026-12-01' },
    { ...veinticinco()[0], id: 'b', area: 'IDC', estado: 'EN_CURSO', fecha: '2026-12-09' },
    { ...veinticinco()[0], id: 'c', area: 'IDC', estado: 'EN_CURSO', fecha: '' },
    { ...veinticinco()[0], id: 'd', area: 'IDC', estado: null, fecha: '2026-12-09' },
    { ...veinticinco()[0], id: 'e', area: 'XXX', estado: 'ESPERA', fecha: '2026-12-09' },
  ];
  const [idc, cgr] = bandasPorArea(/** @type {any} */ (base), null);
  assert.deepEqual(idc.items.map((it) => it.proyecto.id), ['b', 'a', 'c']);
  assert.deepEqual(idc.items.map((it) => it.fila), [0, 1, 2]);
  assert.equal(cgr.items.length, 0);
  assert.equal(cgr.alto, 1);
});

test('bandasPorArea: el filtro por proyecto deja solo ese proyecto y 25 filas siguen siendo 25 sin filtro', () => {
  const todas = veinticinco();
  assert.equal(bandasPorArea(todas, 'p7').reduce((n, b) => n + b.items.length, 0), 1);
  assert.equal(bandasPorArea(todas, '').reduce((n, b) => n + b.items.length, 0), 25);
});

test('tira24h: 24 casillas, la última es la hora más reciente; fuera de 24 h, negativo o no numérico no cuenta; el filtro cuenta solo el proyecto', () => {
  assert.equal(HORAS_TIRA, 24);
  const m = monitor();
  const t = tira24h(m.eventos, null);
  assert.equal(t.length, 24);
  assert.equal(t[23], 7, 'e99 y e01 a e06, de la última hora (e99 es el consumo anormal)');
  assert.equal(t[22], 1, 'e07');
  assert.equal(t[17], 1, 'e08 hace 400 min = 6 horas atrás');
  assert.equal(t.reduce((a, b) => a + b, 0), 9);
  const raros = [{ haceMin: -5, proyecto: null }, { haceMin: 24 * 60, proyecto: null }, { haceMin: 'x', proyecto: null }, { haceMin: null, proyecto: null }, { haceMin: 24 * 60 - 1, proyecto: null }];
  const cuenta = tira24h(/** @type {any} */ (raros), null);
  assert.equal(cuenta.reduce((a, b) => a + b, 0), 1);
  assert.equal(cuenta[0], 1, 'la casilla más vieja');
  assert.equal(tira24h(m.eventos, '009').reduce((a, b) => a + b, 0), 3);
  assert.equal(tira24h([], null).length, 24);
});

test('historial: del más reciente al más viejo; el título de un evento solo viaja en consumo anormal y despliegue, el resto dice su tipo; SESION_MSG sin texto (De → Para); el filtro por proyecto', () => {
  const m = monitor();
  const h = historial(m.eventos, null);
  assert.deepEqual(h.map((e) => e.id), ['e99', 'e01', 'e02', 'e03', 'e04', 'e05', 'e06', 'e07', 'e08']);
  assert.equal(h[0].texto, 'Consumo anormal · 5,2× su promedio por hora');
  assert.equal(h[2].texto, 'Fábrica Inv → Líder de Fábrica');
  assert.equal(h[1].texto, 'Commit', 'el título de un COMMIT es texto de sesión: se dice el tipo');
  // el fixture trae el despliegue (de 008) con título null: se dice el tipo; con la plantilla, la conserva
  assert.equal(h[6].texto, 'Despliegue', 'un despliegue sin título dice su tipo');
  const conPlantilla = historial(monitor((o) => { o.eventos[6].titulo = 'Despliegue verificado'; }).eventos, null);
  assert.equal(conPlantilla[6].texto, 'Despliegue verificado', 'el despliegue conserva su título de plantilla');
  assert.equal(h[1].hace, 'hace 1 min');
  assert.equal(h[8].hace, 'hace 6 h');
  assert.deepEqual(historial(m.eventos, '009').map((e) => e.id), ['e01', 'e03', 'e04']);
  assert.deepEqual(historial([], null), []);
  const sinTitulo = monitor((o) => { o.eventos[1].titulo = null; o.eventos[2].de = null; });
  assert.equal(historial(sinTitulo.eventos, null)[1].texto, 'Commit');
  assert.equal(historial(sinTitulo.eventos, null)[2].texto, '— → Líder de Fábrica');
});

test('haceTexto: minutos, horas y días; lo que no es un número válido es «—»', () => {
  assert.deepEqual([0, 1, 59, 60, 119, 1439, 1440, 5760].map(haceTexto), ['hace 0 min', 'hace 1 min', 'hace 59 min', 'hace 1 h', 'hace 1 h', 'hace 23 h', 'hace 1 d', 'hace 4 d']);
  for (const x of [null, undefined, -1, 1.5, 'x', NaN]) assert.equal(haceTexto(x), '—', String(x));
});

test('cambios: detecta cambio de etapa y de estado por proyecto; sin anterior no hay cambios; proyectos nuevos o idénticos no cuentan', () => {
  const antes = monitor();
  const despues = monitor((o) => { o.proyectos[4].etapa.valor = 'INTEGRA'; o.proyectos[3].estado = 'ESPERA'; o.proyectos.push({ id: 'n1', area: 'INV', estado: 'EN_CURSO' }); });
  assert.deepEqual(cambios(null, despues), []);
  assert.deepEqual(cambios(antes, antes), []);
  assert.deepEqual(cambios(antes, despues), [
    { id: '008', tipo: 'estado', de: 'EN_CURSO', a: 'ESPERA' },
    { id: '009', tipo: 'etapa', de: 'REVISION', a: 'INTEGRA' },
  ]);
});

test('alturaPulso: 0 a 8 proporcional al máximo; sin máximo o valores raros dan 0', () => {
  assert.deepEqual([0, 1, 4, 8].map((v) => alturaPulso(v, 8)), [0, 1, 4, 8]);
  assert.equal(alturaPulso(3, 24), 1);
  assert.equal(alturaPulso(24, 24), 8);
  for (const [v, max] of [[1, 0], [-1, 5], [/** @type {any} */ ('x'), 5], [5, NaN]]) assert.equal(alturaPulso(v, max), 0);
});

test('orbitas: un punto por agente con tope de 4; lo no entero o negativo es 0', () => {
  assert.deepEqual([0, 1, 2, 4, 9].map(orbitas), [0, 1, 2, 4, 4]);
  for (const x of [-1, 1.5, null, 'a', undefined]) assert.equal(orbitas(x), 0);
});

test('leerMonitor: descarta proyectos con id vacío o repetido (queda el primero) y eventos con tipo fuera de la lista', () => {
  const m = monitor((o) => {
    o.proyectos.push({ ...o.proyectos[0], titulo: 'repetido' }, { ...o.proyectos[1], id: '' }, { ...o.proyectos[1], id: 7 });
    o.eventos.push({ ...o.eventos[0], id: 'zz1', tipo: 'INVENTADO' }, { ...o.eventos[0], id: 'zz2', tipo: null }, { ...o.eventos[0], id: 'zz3' });
  });
  assert.equal(m.proyectos.length, 10);
  assert.equal(proy(m, '002').titulo, 'Protección Infantil');
  assert.deepEqual(m.eventos.map((/** @type {any} */ e) => e.id).slice(-1), ['zz3']);
  assert.equal(m.eventos.length, 10);
});

test('sinClasificar: el proyecto con área desconocida o estado desconocido no desaparece: se cuenta aparte; el filtro lo respeta', () => {
  const m = monitor((o) => { o.proyectos[5].estado = 'ROTO'; o.proyectos[6].area = 'XXX'; });
  assert.deepEqual(sinClasificar(m.proyectos, null).map((p) => p.id), ['i1', 'i2']);
  assert.deepEqual(sinClasificar(m.proyectos, 'i2').map((p) => p.id), ['i2']);
  assert.deepEqual(sinClasificar(m.proyectos, '009'), []);
  assert.deepEqual(sinClasificar(monitor().proyectos, null), []);
  const bandas = bandasPorArea(m.proyectos, null);
  assert.equal(bandas.reduce((n, b) => n + b.items.length, 0) + 2, 10, 'bandas + sin clasificar = todas las filas');
});

test('aBogota: convierte Z, +00:00 y otros desfases a America/Bogota (-05:00); sin zona o inválido da null; nunca devuelve UTC sin convertir', () => {
  assert.deepEqual(aBogota('2026-12-18T04:59:00Z'), { dia: '12-17', hora: '23:59' });
  assert.deepEqual(aBogota('2026-12-18T04:59:00+00:00'), { dia: '12-17', hora: '23:59' });
  assert.deepEqual(aBogota('2026-12-18T04:59:00.250+0000'), { dia: '12-17', hora: '23:59' });
  assert.deepEqual(aBogota('2026-12-17T23:59:00-05:00'), { dia: '12-17', hora: '23:59' });
  assert.deepEqual(aBogota('2026-12-18T05:30:00+01:00'), { dia: '12-17', hora: '23:30' });
  assert.deepEqual(aBogota('2026-01-01T00:00:00Z'), { dia: '12-31', hora: '19:00' });
  assert.deepEqual(aBogota('2026-12-18T07:03'), null, 'sin zona no se adivina');
  for (const x of ['', null, undefined, 5, 'ayer', '2026-13-40T99:99:00Z']) assert.equal(aBogota(x), null, String(x));
});

test('leerMonitor: acepta exactamente `monitor-6` y rechaza `monitor-5`, `monitor-4`, `monitor-3`, `monitor-2` y `monitor-1` con «esquema distinto»', () => {
  const con = (/** @type {string} */ esquema) => leerMonitor(JSON.stringify({ ...JSON.parse(TEXTO), esquema }));
  assert.equal(con('monitor-6').ok, true);
  assert.deepEqual(con('monitor-5'), { ok: false, motivo: 'esquema distinto' }, 'monitor-5 se rechaza: la pagina avisa y se recupera sola en la siguiente lectura');
  assert.deepEqual(con('monitor-4'), { ok: false, motivo: 'esquema distinto' });
  assert.deepEqual(con('monitor-3'), { ok: false, motivo: 'esquema distinto' });
  assert.deepEqual(con('monitor-2'), { ok: false, motivo: 'esquema distinto' });
  assert.deepEqual(con('monitor-1'), { ok: false, motivo: 'esquema distinto' });
  for (const otro of ['monitor-7', 'monitor-60', 'Monitor-6', 'monitor-6 ', ' monitor-6', 'monitor-', '3', '']) assert.equal(con(otro).ok, false, otro);
  assert.equal(leerMonitor(JSON.stringify({ ...JSON.parse(TEXTO), esquema: 2 })).ok, false);
});

test('leerMonitor: la versión que acepta es la constante del esquema (MONITOR_VERSION): web y recolector no se separan', () => {
  assert.equal(MONITOR_VERSION, 'monitor-6');
  const con = (/** @type {string} */ esquema) => leerMonitor(JSON.stringify({ ...JSON.parse(TEXTO), esquema }));
  assert.equal(con(MONITOR_VERSION).ok, true);
  assert.deepEqual(con(`${MONITOR_VERSION}x`), { ok: false, motivo: 'esquema distinto' });
});

test('contadores: decide_direccion entero queda entero, 0 queda 0 (no es «sin dato») y null o un valor que no es entero ≥ 0 queda null', () => {
  const decide = (/** @type {unknown} */ v) => monitor((o) => { o.contadores.decide_direccion = v; }).contadores.decideDireccion;
  assert.equal(decide(0), 0);
  assert.equal(decide(7), 7);
  for (const malo of [null, -1, 1.5, '3', true, [], {}]) assert.equal(decide(malo), null, JSON.stringify(malo));
  assert.equal(monitor((o) => { delete o.contadores.decide_direccion; }).contadores.decideDireccion, null);
  const resto = monitor((o) => { o.contadores.decide_direccion = null; }).contadores;
  assert.deepEqual(resto, { trabajando: 2, trabajandoRoles: ['Líder de Fábrica', 'Desarrollo Cerebro'], enRevision: 1, decideDireccion: null, agentes: 4 }, 'los demás contadores siguen con su dato');
});

test('programadas: `null` es «sin dato» y se conserva null; `[]` es «sin tareas» y se conserva []; lo que no es arreglo es null', () => {
  const prog = (/** @type {unknown} */ v) => monitor((o) => { o.programadas = v; }).programadas;
  assert.equal(prog(null), null);
  assert.deepEqual(prog([]), []);
  for (const malo of [{}, 'x', 7, true, { length: 3 }]) assert.equal(prog(malo), null, JSON.stringify(malo));
  assert.equal(prog([{ nombre: 'Tarea inventada', cron: '0 * * * *', activa: true, ultima: null, proxima: null, estado: 'OK' }]).length, 1);
});
