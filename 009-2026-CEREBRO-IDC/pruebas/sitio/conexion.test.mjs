// @ts-check
// conexion.mjs: aplicar() -> validarFoto -> pintar, el estado de tiempo real y el respaldo de lectura.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { crearConexion } from '../../sitio/app/conexion.mjs';
import { diferencia } from '../../sitio/esquema/delta.mjs';
import { validarFoto } from '../../sitio/esquema/validar.mjs';

const TEXTO = readFileSync(new URL('./foto-pagina.ficticio.json', import.meta.url), 'utf8');
const FOTO = JSON.parse(TEXTO);

class FuenteFalsa {
  constructor() { this.cerrada = false; /** @type {Map<string, Function>} */ this.oyentes = new Map(); }
  /** @param {string} t @param {Function} f */
  addEventListener(t, f) { this.oyentes.set(t, f); }
  close() { this.cerrada = true; }
  /** @param {string} t @param {object} [e] */
  emitir(t, e = {}) { this.oyentes.get(t)?.({ data: '', lastEventId: '', ...e }); }
}

function montar(extra = {}) {
  /** @type {FuenteFalsa[]} */
  const fuentes = [];
  const pintadas = /** @type {any[]} */ ([]);
  const estado = { ahora: 1000 * 1000 };
  const c = crearConexion({
    crearFuente: () => { const f = new FuenteFalsa(); fuentes.push(f); return f; },
    validar: validarFoto,
    ahora: () => estado.ahora,
    unaVez: () => () => {},
    azar: () => 0.5,
    alFoto: (/** @type {any} */ foto) => pintadas.push(foto),
    alCambio: () => {},
    ...extra,
  });
  return { c, fuentes, pintadas, estado };
}

test('event: foto con una foto válida: se valida, se guarda y se entrega para pintar', () => {
  const { c, fuentes, pintadas } = montar();
  fuentes[0].emitir('open');
  fuentes[0].emitir('foto', { data: TEXTO, lastEventId: '1' });
  assert.equal(pintadas.length, 1);
  assert.deepEqual(pintadas[0], FOTO);
  assert.deepEqual(c.foto(), FOTO);
});

test('event: foto inválida (tipo malo, otra versión, JSON roto): no se pinta y se reconecta', () => {
  for (const malo of ['no es json', TEXTO.replace('cerebro-2', 'cerebro-1'), JSON.stringify({ ...FOTO, extra: 1 })]) {
    const { fuentes, pintadas, c } = montar();
    fuentes[0].emitir('foto', { data: malo, lastEventId: '1' });
    assert.equal(pintadas.length, 0);
    assert.equal(fuentes[0].cerrada, true);
    assert.equal(c.foto(), null);
  }
});

test('event: delta: aplicar, luego validarFoto y luego pintar; el resultado es la foto nueva', () => {
  const { fuentes, pintadas } = montar();
  fuentes[0].emitir('foto', { data: TEXTO, lastEventId: '1' });
  const nueva = structuredClone(FOTO);
  nueva.generada = '2026-12-17T10:25-05:00';
  nueva.eventos[0].texto = 'texto nuevo <b>x</b>';
  fuentes[0].emitir('delta', { data: JSON.stringify(diferencia(FOTO, nueva)), lastEventId: '2' });
  assert.equal(pintadas.length, 2);
  assert.deepEqual(pintadas[1], nueva);
});

test('event: delta que deja la foto inválida, o que no es un delta, o sin foto base: no se pinta y se reconecta', () => {
  const casos = [
    JSON.stringify({ pon: [{ ruta: ['esquema'], valor: 'cerebro-9' }], quita: [] }),
    JSON.stringify({ pon: [{ ruta: ['cabecera', 'bandeja_abiertos'], valor: 'muchos' }], quita: [] }),
    'no es json',
    '[]',
    JSON.stringify({ pon: [{ ruta: ['__proto__', 'x'], valor: 1 }], quita: [] }),
  ];
  for (const d of casos) {
    const { fuentes, pintadas, c } = montar();
    fuentes[0].emitir('foto', { data: TEXTO, lastEventId: '1' });
    fuentes[0].emitir('delta', { data: d, lastEventId: '2' });
    assert.equal(pintadas.length, 1, d);
    assert.equal(fuentes[0].cerrada, true, d);
    assert.deepEqual(c.foto(), FOTO, 'la foto buena queda');
  }
});

test('tiempoReal(): null hasta que la conexión abrió una vez (sin SSE en el servidor, la página sigue como antes)', () => {
  const { c, fuentes, estado } = montar();
  assert.equal(c.tiempoReal(), null);
  fuentes[0].emitir('error');
  assert.equal(c.tiempoReal(), null, 'un 404 de /eventos nunca activa el tiempo real');
  assert.equal(c.sana(), false);
  fuentes[1]?.emitir('open');
  estado.ahora += 0;
  assert.equal(c.tiempoReal(), null, 'sin fuentes[1] (sin temporizador) sigue en null');
});

test('tiempoReal() tras abrir: abierta y la edad del último latido; sana() solo con latido de menos de 45 s', () => {
  const { c, fuentes, estado } = montar();
  fuentes[0].emitir('open');
  fuentes[0].emitir('ping', { data: '0' });
  assert.deepEqual(c.tiempoReal(), { abierta: true, latidoMs: 0 });
  assert.equal(c.sana(), true);
  estado.ahora += 44_000;
  assert.equal(c.sana(), true);
  estado.ahora += 2_000;
  assert.equal(c.sana(), false);
  assert.deepEqual(c.tiempoReal(), { abierta: true, latidoMs: 46_000 });
  fuentes[0].emitir('error');
  assert.deepEqual(c.tiempoReal(), { abierta: false, latidoMs: 46_000 });
});

test('abierta sin ningún latido todavía: no es sana (se sigue leyendo foto.json)', () => {
  const { c, fuentes } = montar();
  fuentes[0].emitir('open');
  assert.equal(c.sana(), false);
});

test('detener cierra la conexión y deja de entregar', () => {
  const { c, fuentes, pintadas } = montar();
  c.detener();
  fuentes[0].emitir('foto', { data: TEXTO, lastEventId: '1' });
  assert.equal(pintadas.length, 0);
  assert.equal(fuentes[0].cerrada, true);
});
