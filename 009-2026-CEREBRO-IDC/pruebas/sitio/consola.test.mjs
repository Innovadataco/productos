// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { armarVista } from '../../sitio/app/vista.mjs';

const RUTA_FOTO = new URL('./foto-pagina.ficticio.json', import.meta.url);
const AHORA = Date.UTC(2026, 11, 17, 15, 22, 0);

/** @returns {any} */
const foto = () => JSON.parse(readFileSync(RUTA_FOTO, 'utf8'));

/** Evento con todas las claves y los nulos por omisión. @param {Record<string, unknown>} p */
const evento = (p) => ({ hora: '10:00', tipo: 'ODIN_SYNC', de: 'bandeja', para: 'github', repo: null, producto: null, cantidad: null, ...p });

/**
 * Arma la vista de la foto ficticia con otros eventos.
 * @param {any[]} eventos
 * @returns {any}
 */
function vistaConEventos(eventos) {
  const f = foto();
  f.eventos = eventos;
  const v = armarVista(f, AHORA);
  assert.equal(v.ok, true);
  return v;
}

/** @param {any} v */
const filas = (v) => v.consola.filas.map((/** @type {any} */ r) => [r.hora, r.etiqueta, r.color, r.frase]);

test('consola de FORMA §10: las 5 filas, en el orden de la foto', () => {
  const v = armarVista(foto(), AHORA);
  assert.deepEqual(filas(v), [
    ['10:15', 'COMMIT', 'c-verde', '2 commits nuevos en el repo de código · Cerebro IDC'],
    ['10:07', 'ODIN-SYNC', 'c-verde', 'odin-sync sube ODIN a GitHub'],
    ['10:01', 'CIERRE', 'c-gris-claro', 'Se cierra un mensaje de CEO IDC para Líder de Fábrica'],
    ['09:58', 'MENSAJE', 'c-cian', 'CEO IDC → Líder de Fábrica · mensaje nuevo en la BANDEJA'],
    ['09:40', 'RECUPERA', 'c-verde', 'BI · responde de nuevo'],
  ]);
  assert.equal(v.consola.sinEventos, null);
});

test('consola: la vista está congelada, filas incluidas', () => {
  const v = armarVista(foto(), AHORA);
  assert.ok(Object.isFrozen(v.consola));
  assert.ok(Object.isFrozen(v.consola.filas));
  assert.ok(Object.isFrozen(v.consola.filas[0]));
});

test('MENSAJE con y sin origen', () => {
  const v = vistaConEventos([
    evento({ tipo: 'MENSAJE', de: 'fabrica_pi', para: 'lider' }),
    evento({ tipo: 'MENSAJE', de: null, para: 'lider' }),
  ]);
  assert.deepEqual(filas(v).map((/** @type {any[]} */ r) => [r[1], r[2], r[3]]), [
    ['MENSAJE', 'c-cian', 'Fábrica PI → Líder de Fábrica · mensaje nuevo en la BANDEJA'],
    ['MENSAJE', 'c-cian', 'Mensaje nuevo para Líder de Fábrica en la BANDEJA'],
  ]);
});

test('CIERRE con y sin origen', () => {
  const v = vistaConEventos([
    evento({ tipo: 'CIERRE', de: 'desarrollo_pi', para: 'fabrica_pi' }),
    evento({ tipo: 'CIERRE', de: null, para: 'fabrica_pi' }),
  ]);
  assert.deepEqual(filas(v).map((/** @type {any[]} */ r) => [r[1], r[2], r[3]]), [
    ['CIERRE', 'c-gris-claro', 'Se cierra un mensaje de Desarrollo PI para Fábrica PI'],
    ['CIERRE', 'c-gris-claro', 'Se cierra un mensaje para Fábrica PI'],
  ]);
});

test('MENSAJE y CIERRE: cada uno de los 8 roles se escribe con su nombre de FORMA §6', () => {
  const nombres = [
    ['ceo_idc', 'CEO IDC'], ['lider', 'Líder de Fábrica'], ['fabrica_pi', 'Fábrica PI'], ['desarrollo_pi', 'Desarrollo PI'],
    ['fabrica_inv', 'Fábrica Inv'], ['desarrollo_inv', 'Desarrollo Inv'], ['fabrica_cerebro', 'Fábrica Cerebro'], ['desarrollo_cerebro', 'Desarrollo Cerebro'],
  ];
  for (const [id, nombre] of nombres) {
    const v = vistaConEventos([evento({ tipo: 'MENSAJE', de: id, para: id }), evento({ tipo: 'CIERRE', de: id, para: id })]);
    assert.equal(v.consola.filas[0].frase, `${nombre} → ${nombre} · mensaje nuevo en la BANDEJA`, id);
    assert.equal(v.consola.filas[1].frase, `Se cierra un mensaje de ${nombre} para ${nombre}`, id);
  }
});

test('COMMIT: 1 commit en singular, n en plural, con y sin producto', () => {
  const base = { tipo: 'COMMIT', de: 'desarrollo_inv', para: 'github', repo: 'gestion' };
  const v = vistaConEventos([
    evento({ ...base, cantidad: 1, producto: null }),
    evento({ ...base, cantidad: 1, producto: 'inversiones' }),
    evento({ ...base, cantidad: 7, producto: null }),
    evento({ ...base, cantidad: 99, producto: 'piweb' }),
  ]);
  assert.deepEqual(filas(v).map((/** @type {any[]} */ r) => r[3]), [
    '1 commit nuevo en la gestión',
    '1 commit nuevo en la gestión · Inversiones',
    '7 commits nuevos en la gestión',
    '99 commits nuevos en la gestión · piweb',
  ]);
  assert.ok(filas(v).every((/** @type {any[]} */ r) => r[1] === 'COMMIT' && r[2] === 'c-verde'));
});

test('COMMIT: cada repo se escribe con su frase de FORMA §6', () => {
  const frases = [['codigo', 'el repo de código'], ['gestion', 'la gestión'], ['odin', 'ODIN']];
  for (const [repo, frase] of frases) {
    const v = vistaConEventos([evento({ tipo: 'COMMIT', de: null, para: 'github', repo, cantidad: 3 })]);
    assert.equal(v.consola.filas[0].frase, `3 commits nuevos en ${frase}`, repo);
  }
});

test('COMMIT: cada producto se escribe con su nombre de FORMA §6', () => {
  const nombres = [['pi', 'PI'], ['bi', 'BI'], ['piweb', 'piweb'], ['inversiones', 'Inversiones'], ['cerebro', 'Cerebro IDC']];
  for (const [producto, nombre] of nombres) {
    const v = vistaConEventos([evento({ tipo: 'COMMIT', de: null, para: 'github', repo: 'codigo', producto, cantidad: 2 })]);
    assert.equal(v.consola.filas[0].frase, `2 commits nuevos en el repo de código · ${nombre}`, producto);
  }
});

test('ODIN_SYNC, CAIDA y RECUPERA: etiqueta, color y frase', () => {
  const v = vistaConEventos([
    evento({ hora: '11:11', tipo: 'ODIN_SYNC', de: 'bandeja', para: 'github' }),
    evento({ hora: '08:05', tipo: 'CAIDA', de: null, para: 'produccion', producto: 'pi' }),
    evento({ hora: '00:00', tipo: 'RECUPERA', de: null, para: 'produccion', producto: 'inversiones' }),
  ]);
  assert.deepEqual(filas(v), [
    ['11:11', 'ODIN-SYNC', 'c-verde', 'odin-sync sube ODIN a GitHub'],
    ['08:05', 'CAÍDA', 'c-rojo', 'PI · no responde'],
    ['00:00', 'RECUPERA', 'c-verde', 'Inversiones · responde de nuevo'],
  ]);
});

test('9 eventos: salen 8, los más nuevos, en el orden de la foto', () => {
  const horas = ['10:08', '10:07', '10:06', '10:05', '10:04', '10:03', '10:02', '10:01', '10:00'];
  const v = vistaConEventos(horas.map((hora) => evento({ hora })));
  assert.deepEqual(v.consola.filas.map((/** @type {any} */ r) => r.hora), horas.slice(0, 8));
});

test('exactamente 8 eventos: salen los 8', () => {
  const v = vistaConEventos(Array.from({ length: 8 }, (_, i) => evento({ hora: `10:0${i}` })));
  assert.equal(v.consola.filas.length, 8);
});

test('sin eventos: ninguna fila y el texto de FORMA §6', () => {
  const v = vistaConEventos([]);
  assert.deepEqual(v.consola.filas, []);
  assert.equal(v.consola.sinEventos, 'Sin eventos en las últimas 24 horas.');
});

test('pie: líneas exactas de FORMA §7 con dd-mm hh:mm de la foto', () => {
  const v = armarVista(foto(), AHORA);
  assert.equal(v.pie.linea1, 'Solo lectura · se actualiza cada 5 minutos · última foto 17-12 10:20 · Cerebro IDC [009]');
  assert.equal(v.pie.linea2, 'Esta página no muestra el texto de los mensajes, montos, datos personales ni detalles de los servidores.');
});

test('pie: con foto vieja sigue diciendo la hora de la última foto', () => {
  const v = armarVista(foto(), AHORA + 3 * 3600000);
  assert.equal(v.pie.linea1, 'Solo lectura · se actualiza cada 5 minutos · última foto 17-12 10:20 · Cerebro IDC [009]');
});
