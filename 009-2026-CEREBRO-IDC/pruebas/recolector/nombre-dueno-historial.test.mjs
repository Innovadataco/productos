// F4 · el historial de 30 dias no guarda ni relee el nombre del dueno (inventado: «Zeltrion»). Todo en carpetas temporales.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { crearHistorial } from '../../recolector/historial-monitor.mjs';
import { crearLimpiaNombre } from '../../recolector/nombre-dueno.mjs';
import { MINUTO_MS, DIA_MS } from '../../recolector/constantes.mjs';
import { MONITOR_TOPE_TEXTO } from '../../sitio/esquema/monitor-esquema.mjs';
import { validarHistorial } from '../../sitio/esquema/validar-monitor.mjs';
import { conTemporal } from './apoyo/temporal.mjs';

const AHORA = Date.parse('2027-01-15T15:00:00Z');
const DIA = '2027-01-15';
const DIA_ANTERIOR = '2027-01-14';
const AVISO = 'aviso: historial ilegible';
const NOMBRE = 'Zeltrion';
const evento = (extra = {}) => ({ ms: AHORA - 5 * MINUTO_MS, proyecto: '009', tipo: 'COMMIT', etapa: 'INTEGRA', rol: 'desarrollo_cerebro', titulo: 'cambio inventado', ...extra });

/** Variantes del nombre sembradas en disco, con lo que debe quedar (el reemplazo va en mayusculas solo si la palabra lo estaba). */
const VARIANTES = [
  ['Zeltrion decide', 'Dirección decide'],
  ['ZELTRION decide', 'DIRECCIÓN decide'],
  ['zeltrion decide', 'Dirección decide'],
  ['Zéltrión decide', 'Dirección decide'],
  ['\uFF3A\uFF45\uFF4C\uFF54\uFF52\uFF49\uFF4F\uFF4E decide', 'Dirección decide'],
  ['Zel\u200Btrion decide', 'Dirección decide'],
  ['Zeltrionista decide', 'Dirección decide'],
  ['revisa con Zeltrion el cambio', 'revisa con Dirección el cambio'],
];

/** Oraculo propio de la prueba (no usa el pliegue del modulo): NFKC, sin formato (Cf), sin tildes, minusculas. */
const plegarOraculo = (t) => t.normalize('NFKC').replace(/\p{Cf}/gu, '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const apariciones = (texto) => plegarOraculo(texto).split(NOMBRE.toLowerCase()).length - 1;

async function conAlmacen(opciones, fn) {
  await conTemporal(async (d) => {
    const estado = path.join(d, 'estado');
    fs.mkdirSync(estado, { mode: 0o700 });
    const carpeta = path.join(estado, 'historial');
    const avisos = [];
    const crear = () => crearHistorial({ dir: estado, registrar: (l) => avisos.push(l), limpia: opciones.limpia === undefined ? crearLimpiaNombre(NOMBRE) : opciones.limpia });
    await fn({ estado, carpeta, avisos, crear, almacen: crear() });
  });
}
const sembrar = (carpeta, texto, dia = DIA) => {
  fs.mkdirSync(carpeta, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(carpeta, `${dia}.json`), texto, { mode: 0o600 });
};
const sembrarEventos = (carpeta, eventos, dia = DIA) => sembrar(carpeta, JSON.stringify({ version: 1, eventos }), dia);
const bytesDe = (carpeta, dia = DIA) => fs.readFileSync(path.join(carpeta, `${dia}.json`), 'utf8');
const huella = (carpeta, dia = DIA) => { const st = fs.statSync(path.join(carpeta, `${dia}.json`)); return `${st.ino}:${st.mtimeMs}:${st.size}`; };

test('la prueba parte de una siembra valida: sin limpieza el nombre queda tal cual en disco y en la lectura', async () => {
  await conAlmacen({ limpia: null }, async ({ carpeta, almacen }) => {
    sembrarEventos(carpeta, VARIANTES.map(([t], i) => evento({ ms: AHORA - (i + 1) * MINUTO_MS, titulo: t })));
    assert.equal(validarHistorial(bytesDe(carpeta)).ok, true, 'la siembra valida en el esquema');
    assert.ok(apariciones(bytesDe(carpeta)) >= VARIANTES.length, 'el oraculo ve cada variante');
    const r = await almacen.guardar({ eventos: [], ahoraMs: AHORA });
    assert.deepEqual(r, { ok: true, escrito: false });
    assert.ok(apariciones(bytesDe(carpeta)) >= VARIANTES.length, 'sin limpia no se toca el archivo');
  });
});

test('guardar SIN eventos nuevos reescribe el archivo del dia con 0 apariciones y con Direccion/DIRECCION donde estaba el nombre', async () => {
  await conAlmacen({}, async ({ carpeta, almacen, avisos }) => {
    sembrarEventos(carpeta, VARIANTES.map(([t], i) => evento({ ms: AHORA - (i + 1) * MINUTO_MS, titulo: t })));
    const antes = huella(carpeta);
    const r = await almacen.guardar({ eventos: [], ahoraMs: AHORA });
    assert.deepEqual(r, { ok: true, escrito: true });
    assert.notEqual(huella(carpeta), antes, 'el archivo se reescribio');
    assert.equal(apariciones(bytesDe(carpeta)), 0, 'ninguna variante sobrevive');
    const porMs = new Map(JSON.parse(bytesDe(carpeta)).eventos.map((e) => [e.ms, e.titulo]));
    VARIANTES.forEach(([, esperado], i) => assert.equal(porMs.get(AHORA - (i + 1) * MINUTO_MS), esperado, esperado));
    assert.deepEqual(avisos, []);
    assert.equal(validarHistorial(bytesDe(carpeta)).ok, true, 'lo escrito valida');
  });
});

test('el segundo guardar NO reescribe: ni inodo, ni contenido, ni escritura en vano', async () => {
  await conAlmacen({}, async ({ carpeta, almacen }) => {
    sembrarEventos(carpeta, [evento({ titulo: 'Zeltrion decide' })]);
    assert.equal((await almacen.guardar({ eventos: [], ahoraMs: AHORA })).escrito, true);
    const huellaLimpia = huella(carpeta);
    const contenido = bytesDe(carpeta);
    assert.deepEqual(await almacen.guardar({ eventos: [], ahoraMs: AHORA }), { ok: true, escrito: false });
    assert.deepEqual(await almacen.guardar({ eventos: [evento({ titulo: 'Zeltrion decide' })], ahoraMs: AHORA }), { ok: true, escrito: false }, 'el mismo evento crudo tampoco');
    assert.equal(huella(carpeta), huellaLimpia);
    assert.equal(bytesDe(carpeta), contenido);
  });
});

test('un proceso nuevo (sin memoria) sobre un archivo ya limpio tampoco reescribe', async () => {
  await conAlmacen({}, async ({ carpeta, almacen, crear }) => {
    sembrarEventos(carpeta, [evento({ titulo: 'Zeltrion decide' })]);
    await almacen.guardar({ eventos: [], ahoraMs: AHORA });
    const antes = huella(carpeta);
    assert.deepEqual(await crear().guardar({ eventos: [], ahoraMs: AHORA }), { ok: true, escrito: false });
    assert.equal(huella(carpeta), antes);
  });
});

test('la escritura limpia el titulo ANTES de escribir: un evento nuevo con el nombre sale como Direccion y es idempotente', async () => {
  await conAlmacen({}, async ({ carpeta, almacen }) => {
    const r = await almacen.guardar({ eventos: [evento({ titulo: 'ZELTRION y Zeltrion aprueban' })], ahoraMs: AHORA });
    assert.deepEqual(r, { ok: true, escrito: true });
    assert.equal(apariciones(bytesDe(carpeta)), 0);
    assert.deepEqual(JSON.parse(bytesDe(carpeta)).eventos.map((e) => e.titulo), ['DIRECCIÓN y Dirección aprueban']);
    const otra = await almacen.guardar({ eventos: [evento({ titulo: 'ZELTRION y Zeltrion aprueban' })], ahoraMs: AHORA });
    assert.deepEqual(otra, { ok: true, escrito: false }, 'el mismo evento crudo, otra vez, no escribe');
  });
});

test('la lectura limpia lo que ya hay en disco aunque los eventos nuevos no lleven el nombre (mezcla con eventos nuevos)', async () => {
  await conAlmacen({}, async ({ carpeta, almacen }) => {
    sembrarEventos(carpeta, [evento({ ms: AHORA - 2 * MINUTO_MS, titulo: 'Zeltrion viejo' })]);
    const r = await almacen.guardar({ eventos: [evento({ ms: AHORA - MINUTO_MS, titulo: 'nuevo limpio' })], ahoraMs: AHORA });
    assert.equal(r.escrito, true);
    assert.equal(apariciones(bytesDe(carpeta)), 0);
    assert.deepEqual(JSON.parse(bytesDe(carpeta)).eventos.map((e) => e.titulo), ['nuevo limpio', 'Dirección viejo']);
  });
});

test('archivo corrupto: aviso fijo y se rehace desde la memoria, sin el nombre', async () => {
  await conAlmacen({}, async ({ carpeta, almacen, avisos }) => {
    sembrar(carpeta, `{"version":1,"eventos":[{"titulo":"${NOMBRE}"`);
    const r = await almacen.guardar({ eventos: [evento({ titulo: 'Zeltrion nuevo' })], ahoraMs: AHORA });
    assert.deepEqual(r, { ok: true, escrito: true });
    assert.deepEqual(avisos, [AVISO]);
    assert.deepEqual(JSON.parse(bytesDe(carpeta)).eventos.map((e) => e.titulo), ['Dirección nuevo']);
    assert.equal(apariciones(bytesDe(carpeta)), 0);
  });
});

test('archivo de otra version: aviso fijo y se rehace desde la memoria, sin el nombre', async () => {
  await conAlmacen({}, async ({ carpeta, almacen, avisos }) => {
    sembrar(carpeta, JSON.stringify({ version: 2, eventos: [evento({ titulo: 'Zeltrion viejo' })] }));
    const r = await almacen.guardar({ eventos: [evento({ titulo: 'otro' })], ahoraMs: AHORA });
    assert.equal(r.escrito, true);
    assert.deepEqual(avisos, [AVISO]);
    assert.deepEqual(JSON.parse(bytesDe(carpeta)), { version: 1, eventos: [evento({ titulo: 'otro' })] });
  });
});

test('archivo de mas de 512 KiB: aviso fijo y se rehace desde la memoria', async () => {
  await conAlmacen({}, async ({ carpeta, almacen, avisos }) => {
    sembrar(carpeta, ' '.repeat(2 ** 19 + 1));
    const r = await almacen.guardar({ eventos: [evento({ titulo: 'Zeltrion nuevo' })], ahoraMs: AHORA });
    assert.equal(r.escrito, true);
    assert.deepEqual(avisos, [AVISO]);
    assert.deepEqual(JSON.parse(bytesDe(carpeta)).eventos.map((e) => e.titulo), ['Dirección nuevo']);
  });
});

test('un dia ANTERIOR sembrado queda intacto (limite declarado: no se toca hasta la poda)', async () => {
  await conAlmacen({}, async ({ carpeta, almacen }) => {
    const ayer = JSON.stringify({ version: 1, eventos: [evento({ ms: AHORA - DIA_MS, titulo: 'Zeltrion de ayer' })] });
    sembrar(carpeta, ayer, DIA_ANTERIOR);
    const antes = huella(carpeta, DIA_ANTERIOR);
    await almacen.guardar({ eventos: [evento({ titulo: 'Zeltrion hoy' })], ahoraMs: AHORA });
    assert.equal(bytesDe(carpeta, DIA_ANTERIOR), ayer);
    assert.equal(huella(carpeta, DIA_ANTERIOR), antes);
    assert.equal(apariciones(bytesDe(carpeta, DIA_ANTERIOR)), 1, 'documenta el limite: el nombre sigue ahi');
    assert.equal(apariciones(bytesDe(carpeta)), 0);
  });
});

test('un titulo de largo igual al tope con el nombre al final sigue validando tras limpiar (al escribir y al releer)', async () => {
  const relleno = 'a'.repeat(MONITOR_TOPE_TEXTO - NOMBRE.length);
  const titulo = `${relleno}${NOMBRE}`;
  assert.equal(titulo.length, MONITOR_TOPE_TEXTO);
  await conAlmacen({}, async ({ carpeta, almacen }) => {
    await almacen.guardar({ eventos: [evento({ titulo })], ahoraMs: AHORA });
    const escrito = JSON.parse(bytesDe(carpeta)).eventos;
    assert.equal(escrito.length, 1);
    assert.ok(escrito[0].titulo.length <= MONITOR_TOPE_TEXTO);
    assert.equal(apariciones(bytesDe(carpeta)), 0);
    assert.equal(validarHistorial(bytesDe(carpeta)).ok, true);
  });
  await conAlmacen({}, async ({ carpeta, almacen }) => {
    sembrarEventos(carpeta, [evento({ titulo })]);
    const r = await almacen.guardar({ eventos: [], ahoraMs: AHORA });
    assert.equal(r.escrito, true);
    const releido = JSON.parse(bytesDe(carpeta)).eventos;
    assert.equal(releido.length, 1, 'el evento no se pierde al revalidar');
    assert.ok(releido[0].titulo.length <= MONITOR_TOPE_TEXTO);
    assert.equal(apariciones(bytesDe(carpeta)), 0);
    assert.equal(validarHistorial(bytesDe(carpeta)).ok, true);
  });
});

test('regresion: con limpia = null el comportamiento es el de hoy (el nombre pasa, nada se reescribe sin eventos nuevos)', async () => {
  await conAlmacen({ limpia: null }, async ({ carpeta, almacen, crear }) => {
    sembrarEventos(carpeta, [evento({ titulo: 'Zeltrion decide' })]);
    const antes = huella(carpeta);
    assert.deepEqual(await almacen.guardar({ eventos: [], ahoraMs: AHORA }), { ok: true, escrito: false });
    assert.equal(huella(carpeta), antes);
    assert.deepEqual(await crear().guardar({ eventos: [evento({ ms: AHORA - MINUTO_MS, titulo: 'Zeltrion nuevo' })], ahoraMs: AHORA }), { ok: true, escrito: true });
    assert.deepEqual(JSON.parse(bytesDe(carpeta)).eventos.map((e) => e.titulo), ['Zeltrion nuevo', 'Zeltrion decide']);
  });
});
