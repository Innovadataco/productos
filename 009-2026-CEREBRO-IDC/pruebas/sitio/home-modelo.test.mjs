// @ts-check
/** Lógica pura del Home: hora de Bogotá, saludo, fecha, cifras, resumen de proyectos y «Continuar». */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  partesBogota, saludo, fechaBogota, cifra, resumenProyectos, textoContinuar, SIN_DATO, CARGANDO, ESTADO_DATOS, cifrasDeMonitor, frasesLinea, anuncioDeCambio,
} from '../../sitio/app/home-modelo.mjs';
import { leerMonitor } from '../../sitio/app/monitor-modelo.mjs';

const JUEVES_10_22 = Date.parse('2026-12-17T10:22:00-05:00');
const MS_MIN = 60 * 1000;

/** @param {string} bogota instante `AAAA-MM-DDTHH:MM` de Bogotá @returns {number} */
const enBogota = (bogota) => Date.parse(`${bogota}:00-05:00`);

test('partesBogota: el jueves 17-12 a las 10:22 de Bogotá da día 17, mes 11, jueves, 10:22', () => {
  assert.deepEqual(partesBogota(JUEVES_10_22), { diaSemana: 4, dia: 17, mes: 11, hora: 10, minuto: 22 });
});

test('partesBogota: un instante que en UTC ya es otro día se lee en el día de Bogotá (restando 5 h fijas)', () => {
  const utcDelDia18 = Date.parse('2026-12-18T02:30:00Z');
  assert.deepEqual(partesBogota(utcDelDia18), { diaSemana: 4, dia: 17, mes: 11, hora: 21, minuto: 30 });
  assert.deepEqual(partesBogota(Date.parse('2026-12-17T04:59:59Z')), { diaSemana: 3, dia: 16, mes: 11, hora: 23, minuto: 59 });
  assert.deepEqual(partesBogota(Date.parse('2026-12-17T05:00:00Z')), { diaSemana: 4, dia: 17, mes: 11, hora: 0, minuto: 0 });
});

test('partesBogota: entradas que no son un instante finito dan null (nada inventado)', () => {
  for (const malo of [NaN, Infinity, -Infinity, null, undefined, '1', {}, [], 8.65e15]) {
    assert.equal(partesBogota(/** @type {any} */ (malo)), null, String(malo));
  }
});

test('partesBogota: el resultado está congelado', () => {
  assert.equal(Object.isFrozen(partesBogota(JUEVES_10_22)), true);
});

test('saludo: bordes 04:59 noches, 05:00 días, 11:59 días, 12:00 tardes, 18:59 tardes, 19:00 noches', () => {
  const hora = (/** @type {string} */ hhmm) => /** @type {any} */ (partesBogota(enBogota(`2026-12-17T${hhmm}`))).hora;
  assert.equal(saludo(hora('04:59')), 'Buenas noches, Dirección.');
  assert.equal(saludo(hora('05:00')), 'Buenos días, Dirección.');
  assert.equal(saludo(hora('11:59')), 'Buenos días, Dirección.');
  assert.equal(saludo(hora('12:00')), 'Buenas tardes, Dirección.');
  assert.equal(saludo(hora('18:59')), 'Buenas tardes, Dirección.');
  assert.equal(saludo(hora('19:00')), 'Buenas noches, Dirección.');
});

test('saludo: la medianoche y las 23 h son noches; cada una de las 24 horas tiene su saludo', () => {
  assert.equal(saludo(0), 'Buenas noches, Dirección.');
  assert.equal(saludo(23), 'Buenas noches, Dirección.');
  const todos = Array.from({ length: 24 }, (_, h) => saludo(h));
  assert.equal(todos.every((s) => s !== ''), true);
  assert.equal(todos.filter((s) => s.startsWith('Buenos días')).length, 7);
  assert.equal(todos.filter((s) => s.startsWith('Buenas tardes')).length, 7);
  assert.equal(todos.filter((s) => s.startsWith('Buenas noches')).length, 10);
});

test('saludo: una hora fuera de 0 a 23, no entera o que no es número da texto vacío', () => {
  for (const malo of [-1, 24, 1.5, NaN, Infinity, '9', null, undefined, {}]) assert.equal(saludo(/** @type {any} */ (malo)), '', String(malo));
});

test('fechaBogota: el jueves 17-12 a las 10:22 sale en mayúsculas con la hora de Bogotá', () => {
  assert.equal(fechaBogota(JUEVES_10_22), 'JUEVES 17 DE DICIEMBRE · 10:22');
});

test('fechaBogota: un instante que en UTC es otro día usa el día de Bogotá, con ceros a la izquierda', () => {
  assert.equal(fechaBogota(Date.parse('2026-12-18T02:30:00Z')), 'JUEVES 17 DE DICIEMBRE · 21:30');
  assert.equal(fechaBogota(Date.parse('2026-12-17T05:00:00Z')), 'JUEVES 17 DE DICIEMBRE · 00:00');
  assert.equal(fechaBogota(Date.parse('2026-12-17T04:59:00Z')), 'MIÉRCOLES 16 DE DICIEMBRE · 23:59');
  assert.equal(fechaBogota(enBogota('2027-01-01T23:59')), 'VIERNES 1 DE ENERO · 23:59');
  assert.equal(fechaBogota(enBogota('2026-03-07T07:05')), 'SÁBADO 7 DE MARZO · 07:05');
});

test('fechaBogota: los siete días y los doce meses tienen nombre', () => {
  const dias = new Set();
  const meses = new Set();
  for (let d = 0; d < 7; d += 1) dias.add(fechaBogota(enBogota('2026-12-13T12:00') + d * 24 * 60 * MS_MIN).split(' ')[0]);
  for (let m = 1; m <= 12; m += 1) meses.add(fechaBogota(enBogota(`2026-${String(m).padStart(2, '0')}-10T12:00`)).split(' ')[3]);
  assert.deepEqual([...dias], ['DOMINGO', 'LUNES', 'MARTES', 'MIÉRCOLES', 'JUEVES', 'VIERNES', 'SÁBADO']);
  assert.deepEqual([...meses], ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE']);
});

test('fechaBogota: un valor no finito o que no es número da texto vacío', () => {
  for (const malo of [NaN, Infinity, null, undefined, '2026', {}]) assert.equal(fechaBogota(/** @type {any} */ (malo)), '', String(malo));
});

test('cifra: un entero no negativo sale como texto; todo lo demás dice «sin dato»', () => {
  assert.equal(SIN_DATO, 'sin dato');
  assert.equal(cifra(0), '0');
  assert.equal(cifra(7), '7');
  assert.equal(cifra(25), '25');
  for (const malo of [null, undefined, NaN, -1, 1.5, Infinity, '3', true, {}, [], 2 ** 60]) assert.equal(cifra(/** @type {any} */ (malo)), 'sin dato', String(malo));
});

/** @param {string} id @param {string | null} estado @param {string} [fecha] @param {string} [titulo] */
const p = (id, estado, fecha = '2026-12-10', titulo = `Titulo ${id}`) => ({ id, codigo: `[${id}]`, titulo, estado, fecha, area: 'IDC' });

test('resumenProyectos: EN_CURSO primero, luego fecha más reciente y luego id; el tope por omisión es 4', () => {
  const r = /** @type {any} */ (resumenProyectos([
    p('b', 'EN_CURSO', '2026-12-10'), p('a', 'EN_CURSO', '2026-12-10'), p('c', 'EN_CURSO', '2026-12-15'),
    p('d', 'EN_CURSO', '2026-12-01'), p('e', 'EN_CURSO', '2026-12-20'),
  ]));
  assert.deepEqual(r.filas.map((/** @type {any} */ f) => f.codigo), ['[e]', '[c]', '[a]', '[b]']);
  assert.equal(r.conteo.EN_CURSO, 5);
});

test('resumenProyectos: EN_CURSO va antes que ESPERA, EN_PAUSA y CERRADO aunque estos sean más recientes', () => {
  const r = /** @type {any} */ (resumenProyectos([
    p('z', 'CERRADO', '2026-12-30'), p('y', 'EN_PAUSA', '2026-12-29'), p('x', 'ESPERA', '2026-12-28'), p('w', 'EN_CURSO', '2026-01-01'),
  ]));
  assert.deepEqual(r.filas.map((/** @type {any} */ f) => f.estado), ['EN_CURSO', 'ESPERA', 'EN_PAUSA', 'CERRADO']);
});

test('resumenProyectos (G6): con menos de 4 en curso se rellena con ESPERA, luego EN_PAUSA, luego CERRADO', () => {
  const r = /** @type {any} */ (resumenProyectos([
    p('1', 'CERRADO'), p('2', 'EN_PAUSA'), p('3', 'EN_CURSO'), p('4', 'ESPERA'), p('5', 'EN_PAUSA'), p('6', 'ESPERA'),
  ]));
  assert.deepEqual(r.filas.map((/** @type {any} */ f) => f.estado), ['EN_CURSO', 'ESPERA', 'ESPERA', 'EN_PAUSA']);
  assert.deepEqual(r.conteo, { EN_CURSO: 1, ESPERA: 2, EN_PAUSA: 2, CERRADO: 1 });
});

test('resumenProyectos: la fecha vacía va al final de su estado y un tope distinto se respeta', () => {
  const lista = [p('a', 'EN_CURSO', ''), p('b', 'EN_CURSO', '2026-12-01'), p('c', 'EN_CURSO', '2026-12-02')];
  assert.deepEqual(/** @type {any} */ (resumenProyectos(lista)).filas.map((/** @type {any} */ f) => f.codigo), ['[c]', '[b]', '[a]']);
  assert.equal(/** @type {any} */ (resumenProyectos(lista, 2)).filas.length, 2);
  assert.equal(/** @type {any} */ (resumenProyectos(lista, 0)).filas.length, 0);
  assert.equal(/** @type {any} */ (resumenProyectos(lista, -3)).filas.length, 3, 'un tope inválido vuelve al de omisión');
  assert.equal(/** @type {any} */ (resumenProyectos(lista, 1.5)).filas.length, 3);
});

test('resumenProyectos: el conteo cuenta TODOS los proyectos, no solo las 4 filas', () => {
  const muchos = Array.from({ length: 12 }, (_, i) => p(`m${i}`, i < 7 ? 'EN_CURSO' : 'CERRADO'));
  const r = /** @type {any} */ (resumenProyectos(muchos));
  assert.equal(r.filas.length, 4);
  assert.deepEqual(r.conteo, { EN_CURSO: 7, ESPERA: 0, EN_PAUSA: 0, CERRADO: 5 });
});

test('resumenProyectos: un estado desconocido o null no cuenta ni sale en las filas', () => {
  const r = /** @type {any} */ (resumenProyectos([p('a', null), p('b', 'INVENTADO'), p('c', 'toString'), p('d', '__proto__'), p('e', 'ESPERA')]));
  assert.deepEqual(r.filas.map((/** @type {any} */ f) => f.codigo), ['[e]']);
  assert.deepEqual(r.conteo, { EN_CURSO: 0, ESPERA: 1, EN_PAUSA: 0, CERRADO: 0 });
});

test('resumenProyectos: la lista vacía da filas vacías y conteo en cero', () => {
  assert.deepEqual(resumenProyectos([]), { filas: [], conteo: { EN_CURSO: 0, ESPERA: 0, EN_PAUSA: 0, CERRADO: 0 } });
});

test('resumenProyectos: lo que no es un arreglo da null', () => {
  for (const malo of [null, undefined, 'x', 3, {}, { length: 2 }, new Set()]) assert.equal(resumenProyectos(/** @type {any} */ (malo)), null, String(malo));
});

test('resumenProyectos: cada fila trae SOLO codigo, titulo y estado (ni id, ni fecha, ni área)', () => {
  const r = /** @type {any} */ (resumenProyectos([p('a', 'EN_CURSO')]));
  assert.deepEqual(Object.keys(r.filas[0]).sort(), ['codigo', 'estado', 'titulo']);
  assert.deepEqual(Object.keys(r.conteo), ['EN_CURSO', 'ESPERA', 'EN_PAUSA', 'CERRADO']);
});

test('resumenProyectos: tolera elementos que no son objetos y textos que no son texto; no muta la entrada y congela la salida', () => {
  const entrada = [p('a', 'EN_CURSO'), null, 7, 'x', [], { estado: 'EN_CURSO', codigo: 5, titulo: {}, id: 'q', fecha: 3 }];
  const copia = JSON.stringify(entrada);
  const r = /** @type {any} */ (resumenProyectos(entrada));
  assert.equal(JSON.stringify(entrada), copia);
  assert.equal(r.filas.length, 2);
  assert.deepEqual(r.filas.find((/** @type {any} */ f) => f.codigo === ''), { codigo: '', titulo: '', estado: 'EN_CURSO' });
  assert.equal(Object.isFrozen(r), true);
  assert.equal(Object.isFrozen(r.filas), true);
  assert.equal(Object.isFrozen(r.filas[0]), true);
  assert.equal(Object.isFrozen(r.conteo), true);
});

test('resumenProyectos: con el monitor de ejemplo, las 4 filas son los EN_CURSO y los conteos suman los 10 proyectos', () => {
  const texto = readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
  const leido = /** @type {any} */ (leerMonitor(texto));
  const r = /** @type {any} */ (resumenProyectos(leido.monitor.proyectos));
  assert.deepEqual(r.filas.map((/** @type {any} */ f) => f.codigo), ['[008]', '[009]', '', '']);
  assert.deepEqual(r.filas.map((/** @type {any} */ f) => f.estado), ['EN_CURSO', 'EN_CURSO', 'EN_CURSO', 'EN_CURSO']);
  assert.deepEqual(r.conteo, { EN_CURSO: 4, ESPERA: 2, EN_PAUSA: 3, CERRADO: 1 });
});

test('textoContinuar: operacion y mapa dan el enlace con el texto del tablero', () => {
  assert.deepEqual(textoContinuar('operacion'), { href: 'index.html', texto: 'Continuar en Control de operación' });
  assert.deepEqual(textoContinuar('mapa'), { href: 'monitor.html', texto: 'Continuar en Mapa vivo' });
  assert.equal(Object.isFrozen(textoContinuar('mapa')), true);
});

test('textoContinuar: inicio, valores raros y claves de Object.prototype dan null', () => {
  for (const malo of ['inicio', '', 'Operacion', ' mapa', 'mapa ', 'otro', null, undefined, 0, 1, true, {}, [], ['mapa'], '__proto__', 'constructor', 'toString', 'hasOwnProperty', { id: 'mapa' }]) {
    assert.equal(textoContinuar(/** @type {any} */ (malo)), null, JSON.stringify(malo));
  }
});

/** @param {(o: any) => void} mutar @returns {any} el monitor normalizado del fixture, con `mutar` aplicado antes de leerlo */
const monitorCon = (mutar) => {
  const o = JSON.parse(readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8'));
  mutar(o);
  const r = /** @type {any} */ (leerMonitor(JSON.stringify(o)));
  assert.equal(r.ok, true);
  return r.monitor;
};

test('cifrasDeMonitor: lee contadores.decideDireccion y trabajando; con el monitor de ejemplo, decide 1 y trabajando 2', () => {
  const monitor = monitorCon(() => {});
  assert.deepEqual(cifrasDeMonitor(monitor), { decide: 1, trabajando: 2 });
  assert.equal(Object.isFrozen(cifrasDeMonitor(monitor)), true);
  assert.deepEqual(Object.keys(cifrasDeMonitor(monitor) ?? {}).sort(), ['decide', 'trabajando']);
  assert.deepEqual(cifrasDeMonitor({ contadores: { trabajando: 5, decideDireccion: 0 } }), { decide: 0, trabajando: 5 });
  assert.deepEqual(cifrasDeMonitor({ contadores: { trabajando: 5, decide: 9, decideX: 9 } }), { decide: undefined, trabajando: 5 }, 'solo esa propiedad');
});

test('cifrasDeMonitor: decide_direccion null del contrato llega como null (sin dato) y no se vuelve 0; trabajando sigue con su dato', () => {
  const monitor = monitorCon((o) => { o.contadores.decide_direccion = null; });
  assert.deepEqual(cifrasDeMonitor(monitor), { decide: null, trabajando: 2 });
  assert.equal(cifra(cifrasDeMonitor(monitor)?.decide), SIN_DATO);
  assert.equal(cifra(cifrasDeMonitor(monitorCon((o) => { o.contadores.decide_direccion = 0; }))?.decide), '0');
});

test('cifrasDeMonitor: sin monitor o sin contadores da null; un contador que falta queda undefined (el pintado dice «sin dato»)', () => {
  for (const malo of [null, undefined, {}, { contadores: null }, { contadores: [] }, { contadores: 'x' }, 7]) assert.equal(cifrasDeMonitor(/** @type {any} */ (malo)), null, String(malo));
  assert.deepEqual(cifrasDeMonitor({ contadores: {} }), { decide: undefined, trabajando: undefined });
});

test('frasesLinea (M4): singular con 1, plural con 0 y con N>1; el sustantivo y el verbo concuerdan', () => {
  assert.deepEqual(frasesLinea(1, 1), {
    decide: { antes: '', despues: ' decisión espera por Dirección' }, trabajando: { antes: '', despues: ' sesión trabajando' },
  });
  assert.deepEqual(frasesLinea(0, 2), {
    decide: { antes: '', despues: ' decisiones esperan por Dirección' }, trabajando: { antes: '', despues: ' sesiones trabajando' },
  });
  assert.equal(frasesLinea(25, 3).decide.despues, ' decisiones esperan por Dirección');
});

test('frasesLinea (M4): sin dato (o cargando) la frase se lee «Decisiones por Dirección: sin dato · Sesiones trabajando: sin dato»', () => {
  for (const malo of [null, undefined, NaN, -1, 1.5, '1']) {
    assert.deepEqual(frasesLinea(/** @type {any} */ (malo), /** @type {any} */ (malo)), {
      decide: { antes: 'Decisiones por Dirección: ', despues: '' }, trabajando: { antes: 'Sesiones trabajando: ', despues: '' },
    }, String(malo));
  }
  assert.equal(Object.isFrozen(frasesLinea(1, 1)), true);
  assert.equal(Object.isFrozen(frasesLinea(1, 1).decide), true);
});

test('CARGANDO y ESTADO_DATOS: el texto de espera es «cargando» y los tipos de estado son tres, congelados', () => {
  assert.equal(CARGANDO, 'cargando');
  assert.deepEqual({ ...ESTADO_DATOS }, { CARGANDO: 'cargando', DATO: 'dato', SIN_DATO: 'sin-dato' });
  assert.equal(Object.isFrozen(ESTADO_DATOS), true);
});

test('anuncioDeCambio (M3): solo habla al pasar a sin dato o al volver el dato; la carga inicial con dato y lo igual callan', () => {
  const { CARGANDO: C, DATO: D, SIN_DATO: S } = ESTADO_DATOS;
  assert.match(anuncioDeCambio(C, S), /^Sin datos del monitor/);
  assert.match(anuncioDeCambio(D, S), /^Sin datos del monitor/);
  assert.match(anuncioDeCambio(S, D), /^Datos del monitor al día/);
  for (const [antes, ahora] of [[C, D], [C, C], [D, D], [S, S], [D, C], [S, C]]) assert.equal(anuncioDeCambio(antes, ahora), '', `${antes} -> ${ahora}`);
  for (const raro of [null, undefined, 'x', 3]) assert.equal(anuncioDeCambio(/** @type {any} */ (raro), /** @type {any} */ (raro)), '');
});
