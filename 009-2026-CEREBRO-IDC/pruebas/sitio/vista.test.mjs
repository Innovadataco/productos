// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { armarVista } from '../../sitio/app/vista.mjs';
import { MS_MINUTO } from '../../sitio/app/hora.mjs';

const RUTA_FOTO = new URL('./foto-pagina.ficticio.json', import.meta.url);
/** 17-12-2026 10:22:00 en Bogotá: dos minutos después de la foto. */
const AHORA = Date.UTC(2026, 11, 17, 15, 22, 0);
const MIN = MS_MINUTO;

/** @returns {any} copia nueva de la foto ficticia (cada prueba muta la suya). */
const foto = () => JSON.parse(readFileSync(RUTA_FOTO, 'utf8'));

/**
 * @param {(f: any) => void} cambio
 * @param {number} [ahora]
 * @returns {any}
 */
function vistaCon(cambio, ahora = AHORA) {
  const f = foto();
  cambio(f);
  return armarVista(f, ahora);
}

/** @param {any} vista @param {string} id */
const nodo = (vista, id) => vista.nodos.find((/** @type {any} */ n) => n.id === id);

test('foto de FORMA §10: cabecera NOMINAL verde, 3 abiertos ámbar, SINCRONIZADO · 10:07 verde', () => {
  const v = armarVista(foto(), AHORA);
  assert.equal(v.ok, true);
  assert.deepEqual(v.cabecera.estado, { texto: 'NOMINAL', color: 'c-verde' });
  assert.deepEqual(v.cabecera.bandeja, { texto: '3 abiertos', color: 'c-ambar' });
  assert.deepEqual(v.cabecera.odin, { texto: 'SINCRONIZADO · 10:07', color: 'c-verde' });
});

test('foto de FORMA §10: barra EN VIVO · foto 10:20 en cian', () => {
  const v = armarVista(foto(), AHORA);
  assert.deepEqual(v.barra, { texto: 'EN VIVO · foto 10:20', color: 'c-cian' });
  assert.equal(v.vieja, false);
});

test('foto de FORMA §10: los 12 nodos salen en el orden de la cuadrícula, con línea y color', () => {
  const v = armarVista(foto(), AHORA);
  const esperado = [
    ['direccion', 'DECIDE', 'c-violeta', false],
    ['ceo_idc', 'ESPERANDO', 'c-ambar', false],
    ['bandeja', '3 ABIERTOS', 'c-ambar', false],
    ['lider', 'TRABAJANDO', 'c-cian', false],
    ['fabrica_pi', 'EN PAUSA', 'c-gris', true],
    ['desarrollo_pi', 'EN PAUSA', 'c-gris', true],
    ['github', '12 COMMITS HOY', 'c-verde', false],
    ['fabrica_inv', 'ACTIVO', 'c-verde', false],
    ['desarrollo_inv', 'TRABAJANDO', 'c-cian', false],
    ['produccion', 'SANO · 4/4 PRODUCTOS', 'c-verde', false],
    ['fabrica_cerebro', 'ACTIVO', 'c-verde', false],
    ['desarrollo_cerebro', 'TRABAJANDO', 'c-cian', false],
  ];
  assert.deepEqual(
    v.nodos.map((/** @type {any} */ n) => [n.id, n.linea.texto, n.linea.color, n.pausa]),
    esperado,
  );
});

test('la vista es inmutable: congelada y sin mutar la foto de entrada', () => {
  const f = foto();
  const antes = JSON.stringify(f);
  const v = armarVista(f, AHORA);
  assert.equal(JSON.stringify(f), antes);
  assert.ok(Object.isFrozen(v));
  assert.ok(Object.isFrozen(v.cabecera));
  assert.ok(Object.isFrozen(v.nodos));
  assert.ok(Object.isFrozen(v.nodos[0]));
});

test('estado_general: cada valor de la lista tiene su texto y color', () => {
  const casos = [['NOMINAL', 'NOMINAL', 'c-verde'], ['ATENCION', 'ATENCIÓN', 'c-ambar'], ['FALLA', 'FALLA', 'c-rojo']];
  for (const [valor, texto, color] of casos) {
    const v = vistaCon((f) => { f.cabecera.estado_general = valor; });
    assert.deepEqual(v.cabecera.estado, { texto, color }, valor);
  }
});

test('estado_rol: cada valor tiene su línea, color y nombre en pausa solo con EN_PAUSA', () => {
  const casos = [
    ['TRABAJANDO', 'TRABAJANDO', 'c-cian', false],
    ['ACTIVO', 'ACTIVO', 'c-verde', false],
    ['ESPERANDO', 'ESPERANDO', 'c-ambar', false],
    ['EN_PAUSA', 'EN PAUSA', 'c-gris', true],
    ['SIN_DATO', 'SIN DATO', 'c-gris', false],
  ];
  for (const rol of ['ceo_idc', 'lider', 'fabrica_pi', 'desarrollo_pi', 'fabrica_inv', 'desarrollo_inv', 'fabrica_cerebro', 'desarrollo_cerebro']) {
    for (const [valor, texto, color, pausa] of casos) {
      const n = nodo(vistaCon((f) => { f.nodos[rol].estado = valor; }), rol);
      assert.deepEqual([n.linea.texto, n.linea.color, n.pausa], [texto, color, pausa], `${rol} ${valor}`);
    }
  }
});

test('BANDEJA: 0 es «al día» verde, 1 es «1 abierto» y 37 es «37 abiertos», en cabecera y nodo', () => {
  const casos = [
    [0, 'al día', 'c-verde', 'AL DÍA', 'c-verde'],
    [1, '1 abierto', 'c-ambar', '1 ABIERTO', 'c-ambar'],
    [37, '37 abiertos', 'c-ambar', '37 ABIERTOS', 'c-ambar'],
  ];
  for (const [n, cab, cabColor, lin, linColor] of casos) {
    const v = vistaCon((f) => { f.cabecera.bandeja_abiertos = n; });
    assert.deepEqual(v.cabecera.bandeja, { texto: cab, color: cabColor }, String(n));
    assert.deepEqual(nodo(v, 'bandeja').linea, { texto: lin, color: linColor }, String(n));
  }
});

test('GitHub: 0 es «SIN COMMITS HOY» gris, 1 es «1 COMMIT HOY» y 12 es «12 COMMITS HOY»', () => {
  const casos = [[0, 'SIN COMMITS HOY', 'c-gris'], [1, '1 COMMIT HOY', 'c-verde'], [12, '12 COMMITS HOY', 'c-verde']];
  for (const [n, texto, color] of casos) {
    const v = vistaCon((f) => { f.nodos.github.commits_hoy = n; });
    assert.deepEqual(nodo(v, 'github').linea, { texto, color }, String(n));
  }
});

test('Producción: SANO, DEGRADADO y CAIDO con su texto y color', () => {
  const casos = [
    ['SANO', 4, 4, 'SANO · 4/4 PRODUCTOS', 'c-verde'],
    ['DEGRADADO', 3, 4, 'DEGRADADO · 3/4 PRODUCTOS', 'c-ambar'],
    ['CAIDO', 0, 4, 'CAÍDO', 'c-rojo'],
  ];
  for (const [estado, arriba, total, texto, color] of casos) {
    const v = vistaCon((f) => { f.nodos.produccion = { estado, arriba, total }; });
    assert.deepEqual(nodo(v, 'produccion').linea, { texto, color }, estado);
  }
});

test('celda ODIN: cada combinación de la FORMA §2 (P2 con la FORMA v0.4)', () => {
  const casos = [
    [true, '0', '10:07', 'SINCRONIZADO · 10:07', 'c-verde'],
    [true, '0', null, 'SINCRONIZADO', 'c-verde'],
    [false, '1_9', '09:00', 'PENDIENTE · 1 a 9', 'c-ambar'],
    [false, '10_MAS', null, 'PENDIENTE · 10 o más', 'c-ambar'],
    [false, '0', '09:00', 'sin dato', 'c-gris'],
    [false, '0', null, 'sin dato', 'c-gris'],
  ];
  for (const [sinc, pend, hora, texto, color] of casos) {
    const v = vistaCon((f) => {
      f.cabecera.odin_sincronizado = sinc; f.cabecera.odin_pendientes = pend; f.cabecera.odin_ultima_sync = hora;
    });
    assert.deepEqual(v.cabecera.odin, { texto, color }, `${sinc} ${pend} ${hora}`);
  }
});

test('foto vieja: 15 min exactos sigue viva', () => {
  const v = armarVista(foto(), Date.UTC(2026, 11, 17, 15, 20) + 15 * MIN);
  assert.equal(v.vieja, false);
  assert.equal(v.barra.texto, 'EN VIVO · foto 10:20');
});

test('foto vieja (15 min + 1 ms): SIN DATOS en cabecera y barra, rojo, nodos atenuados con su último estado', () => {
  const v = armarVista(foto(), Date.UTC(2026, 11, 17, 15, 20) + 15 * MIN + 1);
  assert.equal(v.ok, true);
  assert.equal(v.vieja, true);
  assert.deepEqual(v.cabecera.estado, { texto: 'SIN DATOS', color: 'c-rojo' });
  assert.deepEqual(v.barra, { texto: 'SIN DATOS DESDE 10:20', color: 'c-rojo' });
  assert.equal(nodo(v, 'lider').linea.texto, 'TRABAJANDO');
});

test('foto vieja: la cabecera de BANDEJA y ODIN conserva su último valor', () => {
  const v = armarVista(foto(), AHORA + 60 * MIN);
  assert.deepEqual(v.cabecera.bandeja, { texto: '3 abiertos', color: 'c-ambar' });
  assert.deepEqual(v.cabecera.odin, { texto: 'SINCRONIZADO · 10:07', color: 'c-verde' });
});
