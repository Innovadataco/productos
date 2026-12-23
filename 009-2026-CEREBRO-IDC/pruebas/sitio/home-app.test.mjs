// @ts-check
/** Cableado del Home con un documento falso: reloj, sondeo de monitor.json, «sin dato» si falla y «Continuar» sin navegar. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { iniciarHome } from '../../sitio/app/home-app.mjs';
import { INTERVALO_MS, PLAZO_LECTURA_MS } from '../../sitio/app/monitor-ciclo.mjs';
import { TOPE_MONITOR_BYTES } from '../../sitio/app/monitor-modelo.mjs';
import { MS_MINUTO } from '../../sitio/app/hora.mjs';
import { crearDocHome } from './home-doc.mjs';

const TEXTO = readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
const JUEVES_10_22 = Date.parse('2026-12-17T10:22:00-05:00');
const IDS_CIFRAS = ['home-c-decide', 'home-c-trabajando', 'home-op-trabajando', 'home-op-decide'];
const IDS_CONTEOS = ['home-n-en-curso', 'home-n-espera', 'home-n-en-pausa', 'home-n-cerrado'];

/** @typedef {{fn: () => void, ms: number, vivo: boolean}} Temporizador */

/**
 * La primera lectura sale al montar: estado, cuerpo y cabecera iniciales se eligen aquí.
 * @param {{respuesta?: () => Promise<any>, ultimo?: () => any, ahora?: number, estado?: number, cuerpo?: string, cabecera?: string}} [o]
 */
function montar(o = {}) {
  const d = crearDocHome();
  const e = {
    ahora: o.ahora ?? JUEVES_10_22,
    cuerpo: o.cuerpo ?? TEXTO,
    estado: o.estado ?? 200,
    cabecera: /** @type {string | null} */ (o.cabecera ?? null),
    pedidas: /** @type {string[]} */ ([]),
    unaVez: /** @type {Temporizador[]} */ ([]),
    cada: /** @type {Temporizador[]} */ ([]),
  };
  const temporizador = (/** @type {Temporizador[]} */ lista) => (/** @type {() => void} */ fn, /** @type {number} */ ms) => {
    const t = { fn, ms, vivo: true };
    lista.push(t);
    return () => { t.vivo = false; };
  };
  const { ciclo } = iniciarHome({
    doc: d.doc,
    pedir: o.respuesta ?? (async (/** @type {string} */ url) => {
      e.pedidas.push(url);
      const cuerpo = e.cuerpo;
      return { ok: e.estado === 200, status: e.estado, headers: { get: () => e.cabecera }, text: async () => cuerpo };
    }),
    ahora: () => e.ahora,
    unaVez: temporizador(e.unaVez),
    cadaIntervalo: temporizador(e.cada),
    leerUltimo: o.ultimo ?? (() => null),
  });
  return { d, e, ciclo };
}

test('al iniciar pinta la fecha y el saludo con el reloj inyectado, sin esperar al monitor', () => {
  const { d } = montar();
  assert.equal(d.el('home-fecha').textContent, 'JUEVES 17 DE DICIEMBRE · 10:22');
  assert.equal(d.el('home-saludo').textContent, 'Buenos días, Dirección.');
});

test('el reloj se repinta con el temporizador inyectado cada 60 s', () => {
  const { d, e } = montar();
  assert.equal(e.cada.length, 1);
  assert.equal(e.cada[0].ms, MS_MINUTO);
  e.ahora = Date.parse('2026-12-17T12:00:00-05:00');
  e.cada[0].fn();
  assert.equal(d.el('home-saludo').textContent, 'Buenas tardes, Dirección.');
  assert.equal(d.el('home-fecha').textContent, 'JUEVES 17 DE DICIEMBRE · 12:00');
});

test('con monitor.json bueno: decide 1 y trabajando 2 (del fixture), 4 filas y los conteos de los 10 proyectos', async () => {
  const { d, e, ciclo } = montar();
  await ciclo.espera();
  assert.deepEqual(e.pedidas, ['monitor.json']);
  assert.equal(d.el('home-c-decide').textContent, '1');
  assert.equal(d.el('home-c-trabajando').textContent, '2');
  assert.equal(d.el('home-op-decide').textContent, '1');
  assert.equal(d.el('home-op-trabajando').textContent, '2');
  assert.equal(d.el('home-proyectos').hijos.length, 4);
  assert.deepEqual(IDS_CONTEOS.map((id) => d.el(id).textContent), ['4', '2', '3', '1']);
});

test('si monitor.json responde 500, las cifras y los conteos dicen «sin dato» y no se lanza nada', async () => {
  const { d, ciclo } = montar({ estado: 500 });
  await ciclo.espera();
  for (const id of [...IDS_CIFRAS, ...IDS_CONTEOS]) assert.equal(d.el(id).textContent, 'sin dato', id);
  assert.equal(d.el('home-proyectos').hijos[0].textContent, 'sin dato');
});

test('la primera lectura con 500 deja «sin dato» (no queda en blanco) y el siguiente sondeo sigue programado', async () => {
  const { d, e, ciclo } = montar({ respuesta: async () => ({ ok: false, status: 500, headers: { get: () => null }, text: async () => '' }) });
  await ciclo.espera();
  for (const id of IDS_CIFRAS) assert.equal(d.el(id).textContent, 'sin dato', id);
  assert.equal(e.unaVez.some((t) => t.vivo && t.ms === INTERVALO_MS), true);
});

test('si la red falla (la promesa se rechaza), «sin dato» y la página sigue viva', async () => {
  const { d, ciclo } = montar({ respuesta: async () => { throw new Error('sin red'); } });
  await ciclo.espera();
  for (const id of IDS_CIFRAS) assert.equal(d.el(id).textContent, 'sin dato', id);
});

test('un cuerpo que no es JSON, de otro esquema o sin proyectos cuenta como fallo: «sin dato»', async () => {
  for (const cuerpo of ['no es json', '{"esquema":"otro","proyectos":[]}', '{"esquema":"monitor-1"}', '{"esquema":"monitor-2","proyectos":[]}', '']) {
    const { d, ciclo } = montar({ cuerpo });
    await ciclo.espera();
    for (const id of IDS_CIFRAS) assert.equal(d.el(id).textContent, 'sin dato', `${id} con ${cuerpo}`);
  }
});

/** @param {(o: any) => void} mutar @returns {string} el fixture con `mutar` aplicado */
const cuerpoCon = (mutar) => { const o = JSON.parse(TEXTO); mutar(o); return JSON.stringify(o); };

test('monitor.json con decide_direccion null: DECIDE dice «sin dato» (línea y tarjeta) y trabajando sigue con su cifra', async () => {
  const { d, ciclo } = montar({ cuerpo: cuerpoCon((o) => { o.contadores.decide_direccion = null; }) });
  await ciclo.espera();
  assert.equal(d.el('home-c-decide').textContent, 'sin dato');
  assert.equal(d.el('home-op-decide').textContent, 'sin dato');
  assert.equal(`${d.el('home-l-decide').textContent}${d.el('home-c-decide').textContent}${d.el('home-d-decide').textContent}`, 'Decisiones por Dirección: sin dato');
  assert.equal(d.el('home-c-trabajando').textContent, '2');
  assert.equal(d.el('home-op-trabajando').textContent, '2');
});

test('monitor.json con decide_direccion 0 dice «0», no «sin dato»; con programadas null el Home no se inmuta', async () => {
  const { d, ciclo } = montar({ cuerpo: cuerpoCon((o) => { o.contadores.decide_direccion = 0; o.programadas = null; }) });
  await ciclo.espera();
  assert.equal(d.el('home-c-decide').textContent, '0');
  assert.equal(d.el('home-op-decide').textContent, '0');
  assert.equal(d.el('home-proyectos').hijos.length, 4);
});

test('un monitor.json del esquema anterior (monitor-2), aunque lo demás sea válido, es «sin dato» en todo: nunca un 0', async () => {
  const { d, ciclo } = montar({ cuerpo: cuerpoCon((o) => { o.esquema = 'monitor-2'; }) });
  await ciclo.espera();
  for (const id of IDS_CIFRAS) assert.equal(d.el(id).textContent, 'sin dato', id);
  assert.equal(d.el('home-estado').textContent, 'Sin datos del monitor: no se pudo leer.');
});

test('si la respuesta declara más del tope de 256 KiB, no se lee el cuerpo y las cifras dicen «sin dato»', async () => {
  const { d, ciclo } = montar({ cabecera: String(TOPE_MONITOR_BYTES + 1) });
  await ciclo.espera();
  for (const id of IDS_CIFRAS) assert.equal(d.el(id).textContent, 'sin dato', id);
});

test('un fallo después de un éxito vuelve a «sin dato» y la lectura siguiente recupera las cifras', async () => {
  const { d, e, ciclo } = montar();
  await ciclo.espera();
  assert.equal(d.el('home-op-trabajando').textContent, '2');
  e.estado = 503;
  await ciclo.leer();
  await ciclo.espera();
  assert.equal(d.el('home-op-trabajando').textContent, 'sin dato');
  e.estado = 200;
  await ciclo.leer();
  await ciclo.espera();
  assert.equal(d.el('home-op-trabajando').textContent, '2');
  assert.equal(d.el('home-proyectos').hijos.length, 4);
});

test('el sondeo es de 5 s y cada lectura tiene un plazo de 10 s (temporizadores inyectados)', async () => {
  const { e, ciclo } = montar();
  await ciclo.espera();
  const plazos = new Set(e.unaVez.map((t) => t.ms));
  assert.equal(plazos.has(INTERVALO_MS), true);
  assert.equal(plazos.has(PLAZO_LECTURA_MS), true);
  assert.equal(INTERVALO_MS, 5 * 1000);
  assert.equal(PLAZO_LECTURA_MS, 10 * 1000);
});

test('una lectura que no responde se corta con el plazo y queda «sin dato»', async () => {
  const { d, e, ciclo } = montar({ respuesta: () => new Promise(() => {}) });
  const plazo = e.unaVez.find((t) => t.ms === PLAZO_LECTURA_MS);
  assert.ok(plazo, 'el plazo se programó al arrancar');
  plazo.fn();
  await ciclo.espera();
  for (const id of IDS_CIFRAS) assert.equal(d.el(id).textContent, 'sin dato', id);
});

test('al volver a verse la pestaña se lee al instante', async () => {
  const { d, e, ciclo } = montar();
  await ciclo.espera();
  assert.equal(e.pedidas.length, 1);
  assert.equal(d.oyentes.visibilitychange.length, 1);
  d.oyentes.visibilitychange[0]();
  await ciclo.espera();
  assert.equal(e.pedidas.length, 2);
});

test('«Continuar»: con «mapa» o «operacion» sale el enlace; con null, inicio o basura queda oculto', () => {
  const casos = /** @type {[any, string | null][]} */ ([['mapa', 'monitor.html'], ['operacion', 'index.html'], [null, null], ['inicio', null], ['__proto__', null], [42, null]]);
  for (const [valor, href] of casos) {
    const { d } = montar({ ultimo: () => valor });
    const a = d.el('home-continuar');
    assert.equal(a.getAttribute('href'), href, String(valor));
    assert.equal(a.classes.has('oculto'), href === null, String(valor));
  }
});

test('«Continuar» solo se lee una vez, nunca navega y no depende del monitor', async () => {
  let lecturas = 0;
  const { d, ciclo } = montar({ ultimo: () => { lecturas += 1; return 'mapa'; } });
  await ciclo.espera();
  assert.equal(lecturas, 1);
  assert.deepEqual(d.navegaciones, []);
  assert.equal(d.el('home-continuar').getAttribute('href'), 'monitor.html');
});

test('si leerUltimo lanza, el Home sigue y «Continuar» queda oculto', async () => {
  const { d, ciclo } = montar({ ultimo: () => { throw new Error('bloqueado'); } });
  await ciclo.espera();
  assert.equal(d.el('home-continuar').classes.has('oculto'), true);
  assert.equal(d.el('home-op-trabajando').textContent, '2');
});

test('ninguna escritura del Home menciona al dueño, «alertas» ni «Sin login»', async () => {
  const { d, e, ciclo } = montar({ ultimo: () => 'mapa' });
  await ciclo.espera();
  e.estado = 500;
  await ciclo.leer();
  await ciclo.espera();
  const prohibido = new RegExp(`${['Je', 'lk'].join('')}|alertas|sin login`, 'i');
  assert.ok(d.escrituras.length > 20);
  for (const t of d.escrituras) assert.doesNotMatch(t, prohibido, t);
});

test('M3 · hasta la primera lectura el Home dice «cargando» (no «sin dato»), y no anuncia nada', () => {
  const { d } = montar({ respuesta: () => new Promise(() => {}) });
  for (const id of [...IDS_CIFRAS, ...IDS_CONTEOS]) assert.equal(d.el(id).textContent, 'cargando', id);
  assert.equal(d.el('home-proyectos').hijos[0].textContent, 'cargando');
  assert.equal(d.el('home-estado').textContent, '');
});

test('M3 · la región de estado solo se escribe al cambiar el tipo: primera lectura buena callada; fallo, aviso; fallo repetido, nada; vuelta del dato, aviso', async () => {
  const { d, e, ciclo } = montar();
  await ciclo.espera();
  assert.equal(d.el('home-estado').textContent, '', 'cargando a dato: sin aviso');
  e.estado = 503;
  await ciclo.leer();
  await ciclo.espera();
  assert.equal(d.el('home-estado').textContent, 'Sin datos del monitor: no se pudo leer.');
  const antes = d.escrituras.length;
  await ciclo.leer();
  await ciclo.espera();
  const nuevas = d.escrituras.slice(antes).filter((t) => /Sin datos del monitor/.test(t));
  assert.deepEqual(nuevas, [], 'un segundo fallo no repite el aviso');
  e.estado = 200;
  await ciclo.leer();
  await ciclo.espera();
  assert.equal(d.el('home-estado').textContent, 'Datos del monitor al día.');
});

test('M3 · si la primera lectura falla, se anuncia «Sin datos» una vez y las cifras dicen «sin dato»', async () => {
  const { d, ciclo } = montar({ estado: 500 });
  await ciclo.espera();
  assert.equal(d.el('home-estado').textContent, 'Sin datos del monitor: no se pudo leer.');
  assert.equal(d.el('home-op-trabajando').textContent, 'sin dato');
});

test('M4 · con el monitor de ejemplo la línea dice «1 decisión espera por Dirección · 2 sesiones trabajando»', async () => {
  const { d, ciclo } = montar();
  await ciclo.espera();
  const texto = (/** @type {string} */ l, /** @type {string} */ c, /** @type {string} */ f) => `${d.el(l).textContent}${d.el(c).textContent}${d.el(f).textContent}`;
  assert.equal(texto('home-l-decide', 'home-c-decide', 'home-d-decide'), '1 decisión espera por Dirección');
  assert.equal(texto('home-l-trabajando', 'home-c-trabajando', 'home-d-trabajando'), '2 sesiones trabajando');
});
