// @ts-check
/**
 * `tokens.por_rol.otras_hoy` (contrato monitor-4, v0.7): lectura validada contra el último día de `dias`, modelo (la línea de la leyenda de «Otras»)
 * y pintado. Datos inventados. Un `otras_hoy` que no cuadra, falta o trae claves de más deja `porRol` en null («Por rol: sin dato»):
 * el resto de tokens y «Ahora» siguen intactos.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { leerPorRol } from '../../sitio/app/tokens-rol-lectura.mjs';
import { leerTokens } from '../../sitio/app/tokens-lectura.mjs';
import { modeloRol, RANGOS, MODOS } from '../../sitio/app/tokens-rol-modelo.mjs';
import { iniciarTokens } from '../../sitio/app/tokens-app.mjs';
import { crearDocFalso } from './doc-falso.mjs';

const TEXTO = readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
const HTML = readFileSync(new URL('../../sitio/index.html', import.meta.url), 'utf8');
const HOY = '2026-12-17';

/** Los 4 tipos de `otras` del último día: suman 1.234 + 5.000 + 2.000 + 3.766 = 12.000 tokens. */
const OTRAS_DIA = Object.freeze([1234, 5000, 2000, 3766]);
/** Partidos en 2 tareas (7.000 tokens) y 3 conversaciones sin rol (5.000 tokens): 12.000. */
const OTRAS_HOY = Object.freeze({ tareas_programadas: { conversaciones: 2, tokens: 7000 }, sin_rol: { conversaciones: 3, tokens: 5000 } });
const LINEA = 'Otras hoy: 2 tareas programadas (7.000 tokens) · 3 conversaciones sin rol reconocible (5.000 tokens)';

/** @param {(p: any) => void} [mutar] @returns {any} `tokens.por_rol` del fixture con `otras` de hoy > 0 y `otras_hoy` que cuadra */
function porRol(mutar) {
  const p = JSON.parse(TEXTO).tokens.por_rol;
  p.dias[59].roles.otras = [...OTRAS_DIA];
  p.otras_hoy = structuredClone(OTRAS_HOY);
  mutar?.(p);
  return p;
}
/** @param {(o: any) => void} [mutar] @returns {string} el monitor.json completo con `otras` de hoy */
function monitor(mutar) {
  const o = JSON.parse(TEXTO);
  o.tokens.por_rol = porRol();
  mutar?.(o);
  return JSON.stringify(o);
}
const respuesta = (/** @type {string} */ cuerpo) => async () => ({ ok: true, status: 200, headers: { get: () => null }, text: async () => cuerpo });
/** @param {string} [cuerpo] */
async function montar(cuerpo = monitor()) {
  const d = crearDocFalso();
  const { ciclo } = iniciarTokens({ doc: d.doc, pedir: respuesta(cuerpo), unaVez: () => () => {} });
  await ciclo.espera();
  return { ...d, el: (/** @type {string} */ id) => /** @type {any} */ (d.elementos.get(id)) };
}
/** @param {any} p @param {object} [entrada] */
const modeloDe = (p, entrada = {}) => modeloRol(p, { hoy: HOY, hora: 12, rango: 'd7', modo: 'todo', ...entrada });

// ---------- lectura ----------

test('leerPorRol: lee `otras_hoy` en camelCase y congelado; el fixture trae ceros', () => {
  const p = leerPorRol(porRol());
  assert.deepEqual(p?.otrasHoy, { tareasProgramadas: { conversaciones: 2, tokens: 7000 }, sinRol: { conversaciones: 3, tokens: 5000 } });
  assert.equal(Object.isFrozen(p?.otrasHoy), true);
  assert.equal(Object.isFrozen(p?.otrasHoy.tareasProgramadas), true);
  assert.equal(Object.isFrozen(p?.otrasHoy.sinRol), true);
  const ceros = leerPorRol(JSON.parse(TEXTO).tokens.por_rol);
  assert.deepEqual(ceros?.otrasHoy, { tareasProgramadas: { conversaciones: 0, tokens: 0 }, sinRol: { conversaciones: 0, tokens: 0 } });
});

test('leerPorRol: cuadra con la suma de los 4 tipos de `otras` del ÚLTIMO día de `dias` (no de otro día)', () => {
  assert.notEqual(leerPorRol(porRol()), null);
  const otroDia = leerPorRol(porRol((p) => { p.dias[58].roles.otras = [9, 9, 9, 9]; }));
  assert.notEqual(otroDia, null, 'un día anterior con otras no cambia la cuenta de hoy');
  assert.equal(leerPorRol(porRol((p) => { p.dias[59].roles.otras = [1234, 5000, 2000, 3767]; })), null, 'un token de diferencia en el último día');
});

test('leerPorRol: sin consumo de `otras` hoy, solo cuadran ceros', () => {
  const sinOtras = (/** @type {any} */ p) => { delete p.dias[59].roles.otras; };
  assert.notEqual(leerPorRol(porRol((p) => { sinOtras(p); p.otras_hoy = { tareas_programadas: { conversaciones: 0, tokens: 0 }, sin_rol: { conversaciones: 0, tokens: 0 } }; })), null);
  assert.equal(leerPorRol(porRol(sinOtras)), null, 'otras_hoy con tokens y otras sin consumo');
});

test('leerPorRol: mutantes de `otras_hoy` dan null (porRol «sin dato»), nunca una cifra a medias', () => {
  const malos = /** @type {[string, (p: any) => void][]} */ ([
    ['suma que no cuadra (tareas +1)', (p) => { p.otras_hoy.tareas_programadas.tokens += 1; }],
    ['suma que no cuadra (sin_rol -1)', (p) => { p.otras_hoy.sin_rol.tokens -= 1; }],
    ['suma que no cuadra (todo en ceros con otras > 0)', (p) => { p.otras_hoy = { tareas_programadas: { conversaciones: 0, tokens: 0 }, sin_rol: { conversaciones: 0, tokens: 0 } }; }],
    ['otras_hoy ausente', (p) => { delete p.otras_hoy; }],
    ['otras_hoy null', (p) => { p.otras_hoy = null; }],
    ['otras_hoy arreglo', (p) => { p.otras_hoy = []; }],
    ['otras_hoy texto', (p) => { p.otras_hoy = 'x'; }],
    ['tareas_programadas ausente', (p) => { delete p.otras_hoy.tareas_programadas; }],
    ['sin_rol ausente', (p) => { delete p.otras_hoy.sin_rol; }],
    ['conversaciones ausente', (p) => { delete p.otras_hoy.sin_rol.conversaciones; }],
    ['tokens ausente', (p) => { delete p.otras_hoy.tareas_programadas.tokens; }],
    ['clave extra en otras_hoy', (p) => { p.otras_hoy.titulo = { conversaciones: 0, tokens: 0 }; }],
    ['clave extra en tareas_programadas', (p) => { p.otras_hoy.tareas_programadas.nombre = 'x'; }],
    ['clave extra en sin_rol', (p) => { p.otras_hoy.sin_rol.id = 'x'; }],
    ['clave heredada en lugar de la propia', (p) => { p.otras_hoy = { tareas_programadas: p.otras_hoy.tareas_programadas, sinRol: p.otras_hoy.sin_rol }; }],
    ['conversaciones negativas', (p) => { p.otras_hoy.sin_rol.conversaciones = -1; }],
    ['conversaciones decimales', (p) => { p.otras_hoy.sin_rol.conversaciones = 1.5; }],
    ['conversaciones texto', (p) => { p.otras_hoy.sin_rol.conversaciones = '3'; }],
    ['tokens negativos', (p) => { p.otras_hoy.tareas_programadas.tokens = -1; p.otras_hoy.sin_rol.tokens = 12001; }],
    ['tokens decimales', (p) => { p.otras_hoy.tareas_programadas.tokens = 7000.5; p.otras_hoy.sin_rol.tokens = 4999.5; }],
    ['tokens sobre el tope del esquema', (p) => { p.otras_hoy.tareas_programadas.tokens = 2 ** 50 + 1; }],
    ['conversaciones NaN', (p) => { p.otras_hoy.sin_rol.conversaciones = Number.NaN; }],
  ]);
  for (const [nombre, mutar] of malos) assert.equal(leerPorRol(porRol(mutar)), null, nombre);
});

test('leerTokens: con `otras_hoy` inválido, porRol es null y el resto de tokens (hoy, mes, «Ahora») queda intacto', () => {
  const crudo = (/** @type {(p: any) => void} */ m) => { const t = JSON.parse(TEXTO).tokens; t.por_rol = porRol(m); return t; };
  const bueno = leerTokens(crudo(() => {}));
  assert.deepEqual(bueno?.porRol?.otrasHoy?.sinRol, { conversaciones: 3, tokens: 5000 });
  for (const mutar of [(/** @type {any} */ p) => { p.otras_hoy.sin_rol.tokens += 1; }, (/** @type {any} */ p) => { delete p.otras_hoy; }, (/** @type {any} */ p) => { p.otras_hoy.extra = 1; }]) {
    const t = leerTokens(crudo(mutar));
    assert.equal(t?.porRol, null);
    assert.equal(t?.calculando, false);
    assert.equal(t?.ahoraPorMinuto, bueno?.ahoraPorMinuto);
    assert.deepEqual(t?.hoy, bueno?.hoy);
    assert.deepEqual(t?.mes, bueno?.mes);
  }
});

// ---------- modelo ----------

test('modeloRol: la línea de «Otras hoy» con las cifras en formato del panel (punto de miles)', () => {
  assert.equal(modeloDe(leerPorRol(porRol())).otrasHoy, LINEA);
  const grande = leerPorRol(porRol((p) => {
    p.dias[59].roles.otras = [1_234_567, 0, 0, 0];
    p.otras_hoy = { tareas_programadas: { conversaciones: 12, tokens: 1_000_000 }, sin_rol: { conversaciones: 1200, tokens: 234_567 } };
  }));
  assert.equal(modeloDe(grande).otrasHoy, 'Otras hoy: 12 tareas programadas (1.000.000 tokens) · 1.200 conversaciones sin rol reconocible (234.567 tokens)');
});

test('modeloRol: singular y plural correctos (1 tarea programada, 1 conversación sin rol reconocible, 1 token)', () => {
  const uno = leerPorRol(porRol((p) => {
    p.dias[59].roles.otras = [1, 0, 0, 1];
    p.otras_hoy = { tareas_programadas: { conversaciones: 1, tokens: 1 }, sin_rol: { conversaciones: 1, tokens: 1 } };
  }));
  assert.equal(modeloDe(uno).otrasHoy, 'Otras hoy: 1 tarea programada (1 token) · 1 conversación sin rol reconocible (1 token)');
  const mezcla = leerPorRol(porRol((p) => {
    p.dias[59].roles.otras = [500, 0, 0, 0];
    p.otras_hoy = { tareas_programadas: { conversaciones: 0, tokens: 0 }, sin_rol: { conversaciones: 2, tokens: 500 } };
  }));
  assert.equal(modeloDe(mezcla).otrasHoy, 'Otras hoy: 0 tareas programadas (0 tokens) · 2 conversaciones sin rol reconocible (500 tokens)');
});

test('modeloRol: si ambas son 0 la línea se omite (null): no hay nada que decir de «Otras» hoy', () => {
  assert.equal(modeloDe(leerPorRol(JSON.parse(TEXTO).tokens.por_rol)).otrasHoy, null);
});

test('modeloRol: la línea es de HOY: no cambia con el rango ni con «Sin lectura de caché»', () => {
  const p = leerPorRol(porRol());
  for (const r of RANGOS) for (const modo of MODOS) assert.equal(modeloDe(p, { rango: r.id, modo }).otrasHoy, LINEA, `${r.id}/${modo}`);
});

// ---------- pintado ----------

test('index.html: el párrafo de la línea existe, empieza oculto, va dentro del panel de tokens y no usa estilos en línea', () => {
  const panel = /<section class="panel tk-panel" id="tokens"[\s\S]*?<\/section>/.exec(HTML)?.[0] ?? '';
  assert.match(panel, /<p class="rr-otras oculto" id="rr-otras"><\/p>/);
  assert.equal(HTML.split('id="rr-otras"').length - 1, 1);
  assert.ok(panel.indexOf('id="rr-otras"') < panel.indexOf('id="tk-fuente"'), 'va antes de la fuente: es parte de la leyenda de «Otras»');
});

test('pintado: con datos coherentes la línea sale con las cifras del formato del panel', async () => {
  const { el } = await montar();
  assert.equal(el('rr-otras').textContent, LINEA);
  assert.equal(el('rr-otras').clases.has('oculto'), false);
  assert.equal(el('rr-sindato').clases.has('oculto'), true);
});

test('pintado: ambas en 0 (el fixture tal cual) la línea no sale, vacía y oculta', async () => {
  const { el } = await montar(TEXTO);
  assert.equal(el('rr-otras').textContent, '');
  assert.equal(el('rr-otras').clases.has('oculto'), true);
});

test('pintado: cambiar de rango o de modo no toca la línea', async () => {
  const { el } = await montar();
  for (const id of ['rr-r-hoy', 'rr-r-m2', 'rr-m-sin', 'rr-r-d7', 'rr-m-todo']) {
    el(id).disparar('click');
    assert.equal(el('rr-otras').textContent, LINEA, id);
    assert.equal(el('rr-otras').clases.has('oculto'), false, id);
  }
});

test('pintado: con por_rol «sin dato» (suma que no cuadra, campo ausente o clave extra) la línea NO sale y el panel dice «Por rol: sin dato»', async () => {
  const casos = /** @type {[string, (o: any) => void][]} */ ([
    ['suma que no cuadra', (o) => { o.tokens.por_rol.otras_hoy.sin_rol.tokens += 1; }],
    ['campo ausente', (o) => { delete o.tokens.por_rol.otras_hoy; }],
    ['clave extra', (o) => { o.tokens.por_rol.otras_hoy.nombre = 'x'; }],
  ]);
  for (const [nombre, mutar] of casos) {
    const { el } = await montar(monitor(mutar));
    assert.equal(el('rr-otras').textContent, '', nombre);
    assert.equal(el('rr-otras').clases.has('oculto'), true, nombre);
    assert.equal(el('rr-sindato').textContent, 'Por rol: sin dato', nombre);
    assert.equal(el('tk-ahora').textContent, '284.000', `${nombre}: «Ahora» global intacto`);
  }
});

test('pintado: tokens null o «calculando» tampoco muestran la línea; la línea queda oculta y vacía', async () => {
  for (const cuerpo of [monitor((o) => { o.tokens = null; }), monitor((o) => { o.tokens = { fuente: 'claude-code-mac', calculando: true }; })]) {
    const { el } = await montar(cuerpo);
    assert.equal(el('rr-otras').clases.has('oculto'), true);
    assert.equal(el('rr-otras').textContent, '');
  }
});

test('pintado: el texto no trae nada fuera del pedido (sin nombres de tarea, títulos ni el nombre del dueño)', async () => {
  const { el } = await montar();
  assert.match(el('rr-otras').textContent, /^Otras hoy: \d[\d.]* tareas? programadas? \(\d[\d.]* tokens?\) · \d[\d.]* conversaci(?:ón|ones) sin rol reconocible \(\d[\d.]* tokens?\)$/);
});
