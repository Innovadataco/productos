// @ts-check
// sse.mjs: EventSource('eventos'), event: foto / delta / ping, secuencia, espera creciente con variación al azar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { iniciarSse, ESPERA_INICIAL_MS, ESPERA_MAXIMA_MS, SILENCIO_MAXIMO_MS } from '../../sitio/app/sse.mjs';

class FuenteFalsa {
  /** @param {string} url */
  constructor(url) { this.url = url; this.cerrada = false; /** @type {Map<string, Function>} */ this.oyentes = new Map(); }
  /** @param {string} tipo @param {Function} fn */
  addEventListener(tipo, fn) { this.oyentes.set(tipo, fn); }
  close() { this.cerrada = true; }
  /** @param {string} tipo @param {{data?: string, lastEventId?: string}} [e] */
  emitir(tipo, e = {}) { this.oyentes.get(tipo)?.({ data: '', lastEventId: '', ...e }); }
}

/** Temporizadores falsos: guarda los pendientes y deja avanzarlos a mano. */
function reloj() {
  /** @type {Array<{fn: () => void, ms: number, vivo: boolean}>} */
  const pendientes = [];
  return {
    pendientes,
    unaVez: (/** @type {() => void} */ fn, /** @type {number} */ ms) => {
      const t = { fn, ms, vivo: true };
      pendientes.push(t);
      return () => { t.vivo = false; };
    },
    vivos: () => pendientes.filter((t) => t.vivo),
    /** Dispara el temporizador vivo más reciente. */
    disparar() { const t = this.vivos().at(-1); assert.ok(t, 'no hay temporizador vivo'); t.vivo = false; t.fn(); return t.ms; },
  };
}

function montar(extra = {}) {
  const r = reloj();
  /** @type {FuenteFalsa[]} */
  const fuentes = [];
  const llamadas = /** @type {string[]} */ ([]);
  const resultados = { foto: true, delta: true };
  const sse = iniciarSse({
    crearFuente: (/** @type {string} */ url) => { const f = new FuenteFalsa(url); fuentes.push(f); return f; },
    unaVez: r.unaVez,
    azar: () => 0.5,
    alFoto: (/** @type {string} */ d) => { llamadas.push(`foto:${d}`); return resultados.foto; },
    alDelta: (/** @type {string} */ d) => { llamadas.push(`delta:${d}`); return resultados.delta; },
    alLatido: () => llamadas.push('latido'),
    alCambio: () => llamadas.push('cambio'),
    ...extra,
  });
  return { r, fuentes, llamadas, resultados, sse };
}

test('sse: abre EventSource("eventos") (mismo origen, URL relativa) y escucha los cinco eventos', () => {
  const { fuentes } = montar();
  assert.equal(fuentes.length, 1);
  assert.equal(fuentes[0].url, 'eventos');
  assert.deepEqual([...fuentes[0].oyentes.keys()].sort(), ['delta', 'error', 'foto', 'open', 'ping']);
});

test('sse: open marca la conexión abierta; error la marca cerrada', () => {
  const { fuentes, sse } = montar();
  assert.equal(sse.abierta(), false);
  fuentes[0].emitir('open');
  assert.equal(sse.abierta(), true);
  fuentes[0].emitir('error');
  assert.equal(sse.abierta(), false);
});

test('sse: event: foto entrega el texto y cuenta como latido', () => {
  const { fuentes, llamadas } = montar();
  fuentes[0].emitir('open');
  fuentes[0].emitir('foto', { data: '{"a":1}', lastEventId: '5' });
  assert.deepEqual(llamadas.filter((l) => l !== 'cambio'), ['foto:{"a":1}', 'latido']);
});

test('sse: event: delta con la secuencia siguiente se entrega; con un salto, cierra y reconecta', () => {
  const { fuentes, llamadas, r, sse } = montar();
  fuentes[0].emitir('open');
  fuentes[0].emitir('foto', { data: 'F', lastEventId: '5' });
  fuentes[0].emitir('delta', { data: 'D6', lastEventId: '6' });
  fuentes[0].emitir('delta', { data: 'D7', lastEventId: '7' });
  assert.deepEqual(llamadas.filter((l) => l.startsWith('delta')), ['delta:D6', 'delta:D7']);
  fuentes[0].emitir('delta', { data: 'D9', lastEventId: '9' });
  assert.equal(llamadas.includes('delta:D9'), false, 'el salto no se aplica');
  assert.equal(fuentes[0].cerrada, true);
  assert.equal(sse.abierta(), false);
  assert.equal(r.vivos().length >= 1, true, 'queda una reconexión programada');
});

test('sse: un delta antes de cualquier foto, o con id inválido o repetido, rompe la secuencia', () => {
  for (const id of ['', 'x', '-1', '1.5']) {
    const { fuentes } = montar();
    fuentes[0].emitir('open');
    fuentes[0].emitir('foto', { data: 'F', lastEventId: '5' });
    fuentes[0].emitir('delta', { data: 'D', lastEventId: id });
    assert.equal(fuentes[0].cerrada, true, `id ${JSON.stringify(id)}`);
  }
  const a = montar();
  a.fuentes[0].emitir('delta', { data: 'D', lastEventId: '1' });
  assert.equal(a.fuentes[0].cerrada, true, 'sin foto previa');
  const b = montar();
  b.fuentes[0].emitir('foto', { data: 'F', lastEventId: '5' });
  b.fuentes[0].emitir('delta', { data: 'D', lastEventId: '5' });
  assert.equal(b.fuentes[0].cerrada, true, 'id repetido');
});

test('sse: una foto sin id válido se acepta, pero deja sin base a los deltas siguientes', () => {
  const { fuentes, llamadas } = montar();
  fuentes[0].emitir('foto', { data: 'F', lastEventId: '' });
  assert.ok(llamadas.includes('foto:F'));
  assert.equal(fuentes[0].cerrada, false);
  fuentes[0].emitir('delta', { data: 'D', lastEventId: '1' });
  assert.equal(fuentes[0].cerrada, true);
});

test('sse: si alFoto o alDelta dicen que el texto no vale, cierra y reconecta', () => {
  const a = montar();
  a.resultados.foto = false;
  a.fuentes[0].emitir('foto', { data: 'malo', lastEventId: '1' });
  assert.equal(a.fuentes[0].cerrada, true);
  const b = montar();
  b.fuentes[0].emitir('foto', { data: 'F', lastEventId: '1' });
  b.resultados.delta = false;
  b.fuentes[0].emitir('delta', { data: 'malo', lastEventId: '2' });
  assert.equal(b.fuentes[0].cerrada, true);
});

test('sse: si alFoto lanza, tampoco rompe la página: cierra y reconecta', () => {
  const { fuentes } = montar({ alFoto: () => { throw new Error('x'); } });
  assert.doesNotThrow(() => fuentes[0].emitir('foto', { data: 'F', lastEventId: '1' }));
  assert.equal(fuentes[0].cerrada, true);
});

test('sse: event: ping con data "0" es un latido; con otro dato se ignora sin romper', () => {
  const { fuentes, llamadas } = montar();
  fuentes[0].emitir('open');
  fuentes[0].emitir('ping', { data: '0' });
  assert.equal(llamadas.filter((l) => l === 'latido').length, 1);
  for (const d of ['', '1', 'x', '0 ', '{"a":1}']) fuentes[0].emitir('ping', { data: d });
  assert.equal(llamadas.filter((l) => l === 'latido').length, 1);
  assert.equal(fuentes[0].cerrada, false);
});

test('sse: la espera crece 5 s, 10 s, 20 s, 40 s, 60 s y se queda en 60 s', () => {
  assert.equal(ESPERA_INICIAL_MS, 5000);
  assert.equal(ESPERA_MAXIMA_MS, 60 * 1000);
  const { fuentes, r } = montar();
  const esperas = [];
  for (let i = 0; i < 7; i += 1) {
    fuentes.at(-1)?.emitir('error');
    esperas.push(r.disparar());
  }
  assert.deepEqual(esperas, [5, 10, 20, 40, 60, 60, 60].map((s) => s * 1000));
  assert.equal(fuentes.length, 8, 'cada espera abre una conexión nueva');
});

test('sse: la espera lleva variación al azar (±20 %) y nunca pasa de 60 s + 20 %', () => {
  const casos = [[0, 4000], [0.5, 5000], [0.999, 5998]];
  for (const [azar, esperado] of casos) {
    const { fuentes, r } = montar({ azar: () => azar });
    fuentes[0].emitir('error');
    assert.ok(Math.abs(r.disparar() - esperado) < 1, `azar ${azar}`);
  }
  const { fuentes, r } = montar({ azar: () => 0.999 });
  for (let i = 0; i < 9; i += 1) { fuentes.at(-1)?.emitir('error'); r.disparar(); }
  fuentes.at(-1)?.emitir('error');
  assert.ok(r.disparar() <= 72000);
});

test('sse: tras una foto o un ping buenos, la espera vuelve a 5 s', () => {
  const { fuentes, r } = montar();
  for (let i = 0; i < 3; i += 1) { fuentes.at(-1)?.emitir('error'); r.disparar(); }
  fuentes.at(-1)?.emitir('ping', { data: '0' });
  fuentes.at(-1)?.emitir('error');
  assert.equal(r.disparar(), 5000);
});

test('sse: una conexión cerrada no entrega nada más (ni foto ni ping ni error) y no duplica reconexiones', () => {
  const { fuentes, llamadas, r } = montar();
  fuentes[0].emitir('error');
  const antes = llamadas.length;
  fuentes[0].emitir('foto', { data: 'tarde', lastEventId: '9' });
  fuentes[0].emitir('ping', { data: '0' });
  fuentes[0].emitir('error');
  assert.equal(llamadas.length, antes);
  assert.equal(r.vivos().filter((t) => t.ms < SILENCIO_MAXIMO_MS).length, 1, 'una sola reconexión pendiente');
});

test('sse: la secuencia empieza de cero en cada conexión nueva', () => {
  const { fuentes, r } = montar();
  fuentes[0].emitir('foto', { data: 'F', lastEventId: '50' });
  fuentes[0].emitir('error');
  r.disparar();
  fuentes[1].emitir('foto', { data: 'F2', lastEventId: '3' });
  fuentes[1].emitir('delta', { data: 'D', lastEventId: '4' });
  assert.equal(fuentes[1].cerrada, false);
});

test('sse: dos minutos sin latido con la conexión abierta: perro guardián cierra y reconecta', () => {
  const { fuentes, r, sse } = montar();
  fuentes[0].emitir('open');
  fuentes[0].emitir('ping', { data: '0' });
  const guardian = r.vivos().find((t) => t.ms === SILENCIO_MAXIMO_MS);
  assert.ok(guardian, 'hay un guardián');
  guardian.fn();
  assert.equal(fuentes[0].cerrada, true);
  assert.equal(sse.abierta(), false);
});

test('sse: cada latido reinicia el guardián (el anterior queda cancelado)', () => {
  const { fuentes, r } = montar();
  fuentes[0].emitir('open');
  fuentes[0].emitir('ping', { data: '0' });
  fuentes[0].emitir('ping', { data: '0' });
  assert.equal(r.vivos().filter((t) => t.ms === SILENCIO_MAXIMO_MS).length, 1);
});

test('sse: crearFuente que lanza (sin EventSource, o URL mala) no rompe: reintenta con espera', () => {
  let n = 0;
  const r = reloj();
  assert.doesNotThrow(() => iniciarSse({
    crearFuente: () => { n += 1; throw new Error('sin EventSource'); },
    unaVez: r.unaVez, azar: () => 0.5, alFoto: () => true, alDelta: () => true, alLatido: () => {}, alCambio: () => {},
  }));
  assert.equal(n, 1);
  assert.equal(r.disparar(), 5000);
  assert.equal(n, 2);
});

test('sse: detener cierra la conexión, cancela las esperas y no vuelve a conectar ni a avisar', () => {
  const { fuentes, r, sse, llamadas } = montar();
  fuentes[0].emitir('open');
  fuentes[0].emitir('error');
  sse.detener();
  assert.equal(r.vivos().length, 0);
  const antes = llamadas.length;
  fuentes[0].emitir('foto', { data: 'F', lastEventId: '1' });
  assert.equal(llamadas.length, antes);
  assert.equal(fuentes.length, 1);
  const otra = montar();
  otra.fuentes[0].emitir('open');
  otra.sse.detener();
  assert.equal(otra.fuentes[0].cerrada, true);
  assert.equal(otra.r.vivos().length, 0);
});

test('sse: ultimaMs guarda cuándo llegó el último latido (la hora entra por parámetro)', () => {
  let ahora = 1000;
  const { fuentes, sse } = montar({ ahora: () => ahora });
  assert.equal(sse.ultimoLatidoMs(), null);
  fuentes[0].emitir('ping', { data: '0' });
  ahora = 5000;
  assert.equal(sse.ultimoLatidoMs(), 1000);
});
