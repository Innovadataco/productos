// Fuente TABLERO (opcional) del Monitor de trabajo: filas de proyecto de un TABLERO ficticio de prueba.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parsearTablero, leerTablero, TOPE_TABLERO_FILAS } from '../../recolector/fuente-tablero.mjs';
import { conTemporal } from './apoyo/temporal.mjs';

const AHORA = Date.parse('2026-12-18T15:00:00Z');
const CABECERA = '| Área | Iniciativa | Estado | Próximo hito | Fecha | Bloqueo | Ficha |\n| --- | --- | --- | --- | --- | --- | --- |\n';
const TABLERO = [
  '# TABLERO ficticio',
  '',
  CABECERA.trimEnd(),
  '| IDC | [002] Protección Infantil inventada | **En pausa** (Persona, 17-dic) · detalle | Hito de ejemplo | 13-dic | — | [ficha](x.md) |',
  '| IDC | [009] Cerebro de ejemplo — con detalle | En curso: algo largo | Hito | ~13-dic | — | [ficha](y.md) |',
  '| IDC | [TAR] Tarea de ejemplo | Máxima prioridad | Hito | 5-ene | — | x |',
  '| CGR | Estudio de ejemplo (en gestión: 099) | **En pausa** (Persona, 17-dic) · detalle | Hito de ejemplo | 13-dic | — | [ficha](x.md) |',
  '| CGR | Estudio con monto $1.500 y 20M inventados · nota | **Cerrada (17-dic): cierre de ejemplo** | — | CONPES 2027 | — | x |',
  '| INV | Ahorro de ejemplo | Negocio cerrado | — | 02-mar | — | x |',
  '| INV | Análisis de ejemplo | Análisis hecho | — | — | En espera de algo | x |',
  '| INV | Otro de ejemplo | En espera de una respuesta | — | 9-feb | — | x |',
  '| IDC | Fila de [008] inventada | En curso | — | — | — | x |',
  '|  |  |  |  |  |  |  |',
  '',
  'Texto suelto, no sale.',
  '',
  '| Otra tabla | sin columnas conocidas |',
  '| --- | --- |',
  '| a | b |',
].join('\n');

test('parsearTablero: titulo sin codigo, sin filas de 008, cortado antes de « — », « (» o « · », estado por la primera palabra clave y fecha dd-mes', () => {
  const f = parsearTablero(TABLERO, { ahoraMs: AHORA });
  assert.deepEqual(f.map((x) => [x.codigo, x.titulo, x.area, x.estado, x.fecha]), [
    ['[002]', 'Protección Infantil inventada', 'IDC', 'EN_PAUSA', '2026-12-17'],
    ['[009]', 'Cerebro de ejemplo', 'IDC', 'EN_CURSO', '2026-12-13'],
    ['[TAR]', 'Tarea de ejemplo', 'IDC', 'EN_CURSO', '2026-01-05'],
    ['', 'Estudio de ejemplo', 'CGR', 'EN_PAUSA', '2026-12-17'],
    ['', 'Estudio con monto y inventados', 'CGR', 'CERRADO', '2026-12-17'],
    ['', 'Ahorro', 'INV', 'CERRADO', '2026-03-02'],
    ['', 'Inversiones 1', 'INV', 'ESPERA', null],
    ['', 'Inversiones 2', 'INV', 'ESPERA', '2026-02-09'],
  ]);
});

test('parsearTablero: no pasa el texto de Estado, Proximo hito, Bloqueo ni Ficha; el titulo se corta a 60 y no lleva montos', () => {
  const texto = JSON.stringify(parsearTablero(TABLERO, { ahoraMs: AHORA }));
  for (const prohibido of ['Persona', 'Hito', 'algo largo', 'ficha', 'x.md', 'respuesta', '$', '1.500', '20M']) assert.ok(!texto.includes(prohibido), prohibido);
  const largo = parsearTablero(`${CABECERA}| IDC | ${'x'.repeat(100)} | En curso | — | — | — | x |`, { ahoraMs: AHORA });
  assert.equal(largo[0].titulo.length, 60);
});

test('parsearTablero: la primera palabra clave manda; una fecha libre o invalida es null; una fila sin iniciativa se omite', () => {
  const fila = (estado, fecha) => parsearTablero(`${CABECERA}| IDC | Algo de ejemplo | ${estado} | — | ${fecha} | — | x |`, { ahoraMs: AHORA })[0];
  assert.equal(fila('En curso, antes en pausa', '—').estado, 'EN_CURSO');
  assert.equal(fila('**En producción** y cerrado', '—').estado, 'EN_CURSO');
  assert.equal(fila('Pausa y luego cerrada', '—').estado, 'EN_PAUSA');
  assert.equal(fila('Sin nada reconocible', '—').estado, 'ESPERA');
  for (const f of ['—', 'CONPES 2027', '40-dic', '12-13', '']) assert.equal(fila('En curso', f).fecha, null, f);
  assert.equal(fila('En curso', '~7-nov').fecha, '2026-11-07');
  assert.deepEqual(parsearTablero(`${CABECERA}| IDC |  | En curso | — | — | — | x |`, { ahoraMs: AHORA }), []);
});

test('parsearTablero: sin texto, vacio o sin tabla da lista vacia; una tabla sin columna Iniciativa no cuenta; tope de filas', () => {
  for (const malo of [null, undefined, 7, '', '# solo titulo\n\nparrafo', '| a | b |\n| --- | --- |\n| [006] | BI |']) assert.deepEqual(parsearTablero(malo, { ahoraMs: AHORA }), [], String(malo));
  const muchas = Array.from({ length: TOPE_TABLERO_FILAS + 5 }, (_, i) => `| IDC | Fila ${i} | En curso | — | — | — | x |`).join('\n');
  assert.equal(parsearTablero(CABECERA + muchas, { ahoraMs: AHORA }).length, TOPE_TABLERO_FILAS);
});

test('B5: el titulo del TABLERO pierde controles, bidi y ancho cero', () => {
  const f = parsearTablero(`${CABECERA}| IDC | Tema\u202e inventado\u200b con\u0007 marca\ufeff | En curso | — | — | — | x |`, { ahoraMs: AHORA });
  assert.equal(f[0].titulo, 'Tema inventado con marca');
});

test('numero-ano de contrato: se quita antes de cortar; un rango de anos y el limite de 60 quedan', () => {
  const titulo = (t) => parsearTablero(`${CABECERA}| IDC | ${t} | En curso | — | — | — | x |`, { ahoraMs: AHORA })[0].titulo;
  assert.equal(titulo('Contrato 453-2025 de ejemplo'), 'Contrato de ejemplo');
  assert.equal(titulo('Plan 2026-2030'), 'Plan 2026-2030');
  assert.equal(titulo('Plan 2022-2026 de ejemplo'), 'Plan 2022-2026 de ejemplo');
  assert.equal(titulo('Estudio 12-2026'), 'Estudio');
  assert.equal(titulo('A 7-2025 y B 99-2024'), 'A y B');
  assert.equal(titulo('Contrato 453-2025 — detalle'), 'Contrato');
  assert.equal(titulo(`${'x'.repeat(50)} 12-2026 ${'y'.repeat(30)}`).length, 60);
});

test('leerTablero: lee un archivo regular; ausente, enlace, relativo o demasiado grande es una falla (sin texto)', async () => {
  await conTemporal(async (d) => {
    const archivo = path.join(d, 'TABLERO.md');
    fs.writeFileSync(archivo, TABLERO);
    const r = await leerTablero({ archivo, ahoraMs: AHORA });
    assert.equal(r.ok, true);
    assert.equal(r.valor.length, 8);
    assert.deepEqual(await leerTablero({ archivo: path.join(d, 'no-existe.md') }), { ok: false, codigo: 'FUENTE' });
    const enlace = path.join(d, 'enlace.md');
    fs.symlinkSync(archivo, enlace);
    assert.equal((await leerTablero({ archivo: enlace })).ok, false);
    const grande = path.join(d, 'grande.md');
    fs.writeFileSync(grande, 'x'.repeat(1024 * 1024 + 1));
    assert.equal((await leerTablero({ archivo: grande })).ok, false);
    assert.equal((await leerTablero({ archivo: 'relativa.md' })).ok, false);
    const justo = path.join(d, 'justo.md');
    fs.writeFileSync(justo, `${CABECERA}| IDC | Fila | En curso | — | — | — | ${'x'.repeat(1024 * 1024 - 200)} |`);
    assert.equal((await leerTablero({ archivo: justo, ahoraMs: AHORA })).ok, true, 'justo en el tope se lee');
  });
});

const filasInv = (...titulos) => parsearTablero(CABECERA + titulos.map((t) => `| INV | ${t} | En curso | — | — | — | x |`).join('\n'), { ahoraMs: AHORA }).map((f) => f.titulo);

test('INV: el titulo real pasa a una categoria de la lista cerrada, por palabra clave sin tildes ni mayusculas', () => {
  assert.deepEqual(filasInv('Ahorro programado de ejemplo'), ['Ahorro']);
  assert.deepEqual(filasInv('Portafolio demo', 'Trii demo'), ['Acciones 1', 'Acciones 2']);
  assert.deepEqual(filasInv('Portafolio demo'), ['Acciones']);
  assert.deepEqual(filasInv('Crédito ficticio A'), ['Crédito']);
  assert.deepEqual(filasInv('CREDITOS varios', 'Préstamo demo', 'Deuda demo').map((t) => t.replace(/ \d+$/, '')), ['Crédito', 'Crédito', 'Crédito']);
  assert.deepEqual(filasInv('Lote de prueba'), ['Inmueble']);
  assert.deepEqual(filasInv('Retención demo'), ['Impuestos']);
  assert.deepEqual(filasInv('Pago DIAN demo', 'Impuestos demo').map((t) => t.replace(/ \d+$/, '')), ['Impuestos', 'Impuestos']);
  assert.deepEqual(filasInv('Algo sin palabra'), ['Inversiones']);
});

test('INV: con varias categorias gana la primera de la lista; repetida lleva numeral por posicion; unica no', () => {
  assert.deepEqual(filasInv('Lote con retención y ahorro'), ['Ahorro']);
  assert.deepEqual(filasInv('Crédito para lote demo'), ['Crédito']);
  assert.deepEqual(filasInv('Lote uno', 'Ahorro demo', 'Apto dos', 'Algo raro', 'Otra cosa'), ['Inmueble 1', 'Ahorro', 'Inmueble 2', 'Inversiones 1', 'Inversiones 2']);
});

test('INV candado: ninguna etiqueta sale fuera de la lista cerrada y el marcador no sale en ninguna parte', () => {
  const RE = /^(Ahorro|Acciones|Crédito|Inmueble|Impuestos|Inversiones)( \d+)?$/;
  const marcador = 'Zzcentinela';
  const titulos = [`${marcador} Medellin apto`, `Casa ${marcador} 99 M`, `${marcador}`, `Lote ${marcador} de Bogotá`, `Retención ${marcador}`, 'Ahorro Zzcentinela', '¿?! rarísimo', 'Portafolio Zzcentinela'];
  const filas = parsearTablero(CABECERA + titulos.map((t) => `| INV | ${t} | En curso | — | — | — | x |`).join('\n'), { ahoraMs: AHORA });
  assert.equal(filas.length, titulos.length);
  for (const f of filas) assert.match(f.titulo, RE, f.titulo);
  assert.ok(!JSON.stringify(filas).includes(marcador));
  assert.ok(!JSON.stringify(filas).toLowerCase().includes('zzcentinela'));
});
