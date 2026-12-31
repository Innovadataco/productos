// @ts-check
/**
 * monitor-5 · los lectores tolerantes de la página (`leerMonitor` y `leerTokens`): corte limpio con monitor-4 y los campos nuevos
 * (`trabajandoRoles`, `hito`, `version`, `etapa.haceMin`, `tokens.ultimos60Min`). Lo que falta o no vale es null y nunca lanza.
 * Datos inventados: el monitor sale del fixture ficticio, cambiado en memoria.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { leerMonitor } from '../../sitio/app/monitor-modelo.mjs';
import { leerTokens } from '../../sitio/app/tokens-lectura.mjs';
import { MONITOR_TRABAJANDO_ROLES_MAX, TOKENS_MINUTOS } from '../../sitio/esquema/monitor-esquema.mjs';

const TEXTO = readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
const VERSION_INVENTADA = '3f9d2c7a41be';
const AJENOS = Object.freeze([undefined, null, 0, 7, -1, 1.5, '', 'texto', true, {}, []]);

const crudo = () => JSON.parse(TEXTO);
/** Lee el fixture cambiado por `cambio` y devuelve el monitor leído. @param {(o: any) => void} cambio */
const leer = (cambio) => { const o = crudo(); cambio(o); const r = leerMonitor(JSON.stringify(o)); assert.equal(r.ok, true); return /** @type {any} */ (r).monitor; };
/** @param {any} m @param {string} id */
const proyecto = (m, id) => m.proyectos.find((/** @type {any} */ p) => p.id === id);

test('corte limpio: leerMonitor acepta monitor-6 (el vigente) y rechaza monitor-5 y monitor-4 con «esquema distinto»', () => {
  assert.equal(leerMonitor(TEXTO).ok, true);
  assert.deepEqual(leerMonitor(JSON.stringify({ ...crudo(), esquema: 'monitor-5' })), { ok: false, motivo: 'esquema distinto' });
  assert.deepEqual(leerMonitor(JSON.stringify({ ...crudo(), esquema: 'monitor-4' })), { ok: false, motivo: 'esquema distinto' });
});

test('el fixture se lee completo: trabajandoRoles, hito, version, haceMin y ultimos60Min salen tal cual del contrato', () => {
  const o = crudo();
  const m = leer(() => {});
  assert.deepEqual(m.contadores.trabajandoRoles, o.contadores.trabajando_roles);
  assert.equal(m.contadores.trabajando, o.contadores.trabajando, 'trabajando sigue siendo el conteo entero');
  for (const p of o.proyectos) {
    assert.equal(proyecto(m, p.id).hito, p.hito, `hito de ${p.id}`);
    assert.equal(proyecto(m, p.id).version, p.version, `version de ${p.id}`);
    assert.equal(proyecto(m, p.id).etapa.haceMin, p.etapa.hace_min, `haceMin de ${p.id}`);
  }
  assert.equal(proyecto(m, '008').version, VERSION_INVENTADA);
  assert.deepEqual(m.tokens.ultimos60Min, o.tokens.ultimos_60_min);
  assert.equal(m.tokens.ultimos60Min.length, TOKENS_MINUTOS);
});

test('trabajandoRoles: falta el campo, no es una lista, tiene un nombre fuera de la lista, repetido o pasa del tope: null', () => {
  assert.equal(leer((o) => { delete o.contadores.trabajando_roles; }).contadores.trabajandoRoles, null);
  for (const malo of AJENOS.filter((x) => !Array.isArray(x))) assert.equal(leer((o) => { o.contadores.trabajando_roles = malo; }).contadores.trabajandoRoles, null, JSON.stringify(malo));
  assert.equal(leer((o) => { o.contadores.trabajando_roles = ['Revisor']; }).contadores.trabajandoRoles, null, 'fuera de la lista cerrada');
  assert.equal(leer((o) => { o.contadores.trabajando_roles = ['lider']; }).contadores.trabajandoRoles, null, 'clave interna, no nombre visible');
  assert.equal(leer((o) => { o.contadores.trabajando_roles = ['CEO IDC', 'CEO IDC']; }).contadores.trabajandoRoles, null, 'repetido');
  assert.equal(leer((o) => { o.contadores.trabajando_roles = ['CEO IDC', 7]; }).contadores.trabajandoRoles, null, 'un elemento que no es texto');
  const nueve = Array.from({ length: MONITOR_TRABAJANDO_ROLES_MAX + 1 }, (_, i) => `Rol ${i}`);
  assert.equal(leer((o) => { o.contadores.trabajando_roles = nueve; }).contadores.trabajandoRoles, null, 'pasa del tope');
});

test('trabajandoRoles: una lista vacía es válida (nadie trabajando) y no se confunde con «sin dato»', () => {
  const m = leer((o) => { o.contadores.trabajando = 0; o.contadores.trabajando_roles = []; });
  assert.deepEqual(m.contadores.trabajandoRoles, []);
});

test('hito: AAAA-MM-DD real pasa; null, ausente, otra forma o una fecha que no existe dan null', () => {
  assert.equal(leer((o) => { proyecto(o, '009').hito = '2026-12-10'; }).proyectos.find((/** @type {any} */ p) => p.id === '009').hito, '2026-12-10');
  const con = (/** @type {any} */ v) => proyecto(leer((o) => { proyecto(o, '009').hito = v; }), '009').hito;
  for (const malo of [...AJENOS, '10-12', '2026-02-31', '2026-12-10T09:00', '2026-1-1']) assert.equal(con(malo), null, JSON.stringify(malo));
  assert.equal(proyecto(leer((o) => { delete proyecto(o, '009').hito; }), '009').hito, null, 'ausente');
});

test('version: 12 hex minúsculas pasa; null, ausente, mayúsculas, otra longitud o no texto dan null', () => {
  const con = (/** @type {any} */ v) => proyecto(leer((o) => { proyecto(o, '008').version = v; }), '008').version;
  assert.equal(con(VERSION_INVENTADA), VERSION_INVENTADA);
  for (const malo of [...AJENOS, VERSION_INVENTADA.toUpperCase(), VERSION_INVENTADA.slice(1), `${VERSION_INVENTADA}0`, 'zzzzzzzzzzzz']) assert.equal(con(malo), null, JSON.stringify(malo));
  assert.equal(proyecto(leer((o) => { delete proyecto(o, '008').version; }), '008').version, null, 'ausente');
});

test('etapa.haceMin: un entero ≥ 0 pasa; negativo, decimal, texto o ausente dan null; sin valor de etapa siempre es null', () => {
  const con = (/** @type {any} */ v) => proyecto(leer((o) => { proyecto(o, '009').etapa.hace_min = v; }), '009').etapa.haceMin;
  assert.equal(con(0), 0);
  assert.equal(con(TOKENS_MINUTOS + 1), TOKENS_MINUTOS + 1);
  for (const malo of AJENOS.filter((x) => !(Number.isInteger(x) && /** @type {number} */ (x) >= 0))) assert.equal(con(malo), null, JSON.stringify(malo));
  assert.equal(proyecto(leer((o) => { delete proyecto(o, '009').etapa.hace_min; }), '009').etapa.haceMin, null, 'ausente');
  const sinValor = proyecto(leer((o) => { proyecto(o, '009').etapa = { valor: null, origen: 'sin_dato', hace_min: 5 }; }), '009');
  assert.equal(sinValor.etapa.haceMin, null, 'sin etapa no hay antigüedad aunque el archivo la traiga');
  assert.equal(proyecto(leer((o) => { proyecto(o, '009').etapa = 7; }), '009').etapa.haceMin, null, 'etapa que no es objeto');
});

test('ultimos60Min: exactamente 60 enteros ≥ 0 pasan; falta, 59, 61, un negativo, un decimal o un texto dan null y el resto de tokens sigue', () => {
  const serie = crudo().tokens.ultimos_60_min;
  const con = (/** @type {any} */ v) => leer((o) => { o.tokens.ultimos_60_min = v; }).tokens;
  assert.deepEqual(con(serie).ultimos60Min, serie);
  for (const malo of [...AJENOS, serie.slice(1), [...serie, 1], serie.map((/** @type {number} */ v, /** @type {number} */ i) => (i === 3 ? -1 : v)), serie.map((/** @type {number} */ v, /** @type {number} */ i) => (i === 3 ? 1.5 : v)), serie.map((/** @type {number} */ v, /** @type {number} */ i) => (i === 3 ? '9' : v))]) {
    const t = con(malo);
    assert.equal(t.ultimos60Min, null, JSON.stringify(malo));
    assert.equal(t.calculando, false, 'las demás cifras de tokens se conservan');
    assert.equal(t.ahoraPorMinuto, crudo().tokens.ahora_por_minuto);
  }
  assert.equal(leer((o) => { delete o.tokens.ultimos_60_min; }).tokens.ultimos60Min, null, 'ausente');
});

test('leerTokens: en «calculando» no hay serie, y la lista que devuelve no se puede cambiar', () => {
  assert.deepEqual(leerTokens({ fuente: 'claude-code-mac', calculando: true, ultimos_60_min: crudo().tokens.ultimos_60_min }), { calculando: true });
  const t = /** @type {any} */ (leerTokens(crudo().tokens));
  assert.ok(Object.isFrozen(t.ultimos60Min));
  assert.equal(leerTokens(null), null);
});

test('los lectores nunca lanzan con campos hostiles: cada campo nuevo con cualquier valor ajeno deja la lectura en pie', () => {
  for (const x of AJENOS) {
    const m = leer((o) => {
      o.contadores.trabajando_roles = x;
      for (const p of o.proyectos) { p.hito = x; p.version = x; p.etapa = { valor: p.etapa.valor, origen: p.etapa.origen, hace_min: x }; }
      o.tokens.ultimos_60_min = x;
    });
    assert.deepEqual(m.contadores.trabajandoRoles, Array.isArray(x) ? x : null, 'una lista vacía es una lista; lo demás, null');
    assert.equal(m.tokens.ultimos60Min, null);
    assert.equal(m.proyectos.length, crudo().proyectos.length);
  }
});
