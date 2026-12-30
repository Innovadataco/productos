// Contrato `monitor-5` que sigue vigente en `monitor-6` (validador portable): el corte limpio (ahora con monitor-5, ver `monitor6-contrato.test.mjs`) y un rechazo por cada regla nueva.
// Campos nuevos: contadores.trabajando_roles, proyectos[].hito, proyectos[].version, etapa.hace_min y tokens.ultimos_60_min.
// Todo parte del fixture inventado del contrato, cambiado en memoria. Datos inventados.
import test from 'node:test';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { validarMonitor } from '../../sitio/esquema/validar-monitor.mjs';
import {
  MONITOR_VERSION, MONITOR_TRABAJANDO_ROLES_MAX, ETAPA_VIGENTE_MIN, TOKENS_MINUTOS, RE_VERSION_CORTA, LISTAS_MONITOR,
} from '../../sitio/esquema/monitor-esquema.mjs';
import { NOMBRE_ROL, MINUTO_MS, HORA_MS, DIA_MS } from '../../recolector/constantes.mjs';

const RUTA_ESQUEMA = new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url);
const RUTA_SITIO = new URL('../sitio/fixtures/monitor-ejemplo.ficticio.json', import.meta.url);
const FIXTURE = fs.readFileSync(RUTA_ESQUEMA, 'utf8');
const md5 = (dato) => crypto.createHash('md5').update(dato).digest('hex');
const NOMBRES = Object.values(NOMBRE_ROL);
const MIN_POR_DIA = DIA_MS / MINUTO_MS;
const VERSION_INVENTADA = '3f9d2c7a41be';
const HITO_INVENTADO = '2026-12-10';
const CONTEO_ALTO = 2 * MONITOR_TRABAJANDO_ROLES_MAX + 1;

const base = () => JSON.parse(FIXTURE);
const validar = (m) => validarMonitor(JSON.stringify(m));
/** Aplica `cambio(monitor)` a una copia del fixture y da el código de rechazo, o 'OK'. */
const codigo = (cambio) => {
  const m = base();
  cambio(m);
  const r = validar(m);
  return r.ok ? 'OK' : r.codigo;
};
/** Cambia la fila del proyecto `id`. */
const enProyecto = (id, cambio) => (m) => { m.proyectos = m.proyectos.map((p) => (p.id === id ? { ...p, ...cambio(p) } : p)); };

test('monitor-6: la versión del contrato es monitor-6 y las constantes con nombre valen lo acordado', () => {
  assert.equal(MONITOR_VERSION, 'monitor-6');
  assert.equal(MONITOR_TRABAJANDO_ROLES_MAX, 8);
  assert.ok(MONITOR_TRABAJANDO_ROLES_MAX >= NOMBRES.length, 'el tope de la lista cubre todos los roles visibles');
  assert.equal(ETAPA_VIGENTE_MIN, HORA_MS / MINUTO_MS);
  assert.equal(TOKENS_MINUTOS, HORA_MS / MINUTO_MS);
  assert.ok(RE_VERSION_CORTA instanceof RegExp);
  assert.deepEqual([...LISTAS_MONITOR.nombre_rol], NOMBRES, 'la lista cerrada es la de nombres visibles de NOMBRE_ROL, en su orden');
});

test('monitor-6: el fixture del contrato pasa tal cual, en las dos copias idénticas, con los campos nuevos coherentes', () => {
  const r = validarMonitor(FIXTURE);
  assert.equal(r.ok, true, r.codigo);
  assert.equal(r.monitor.esquema, 'monitor-6');
  assert.equal(fs.readFileSync(RUTA_SITIO, 'utf8'), FIXTURE, 'las dos copias son idénticas byte a byte');
  assert.equal(md5(fs.readFileSync(RUTA_SITIO)), md5(FIXTURE));
  const m = base();
  assert.equal(m.contadores.trabajando_roles.length, Math.min(m.contadores.trabajando, MONITOR_TRABAJANDO_ROLES_MAX));
  assert.equal(m.tokens.ultimos_60_min.length, TOKENS_MINUTOS);
  assert.deepEqual(m.tokens.ultimos_60_min.slice(-5), Array(5).fill(m.tokens.ahora_por_minuto), 'los últimos 5 minutos son ahora_por_minuto');
  for (const p of m.proyectos) {
    assert.ok('hito' in p && 'version' in p, `la fila ${p.id} trae hito y version`);
    assert.equal(p.etapa.hace_min === null, p.etapa.valor === null, `hace_min es null solo si valor es null (${p.id})`);
    if (p.id !== '008') assert.equal(p.version, null, `solo 008 trae version (${p.id})`);
  }
  assert.match(m.proyectos.find((p) => p.id === '008').version, RE_VERSION_CORTA);
});

test('corte limpio: un monitor.json con esquema monitor-4 se rechaza con ESQUEMA, aunque traiga los campos nuevos', () => {
  assert.equal(codigo((m) => { m.esquema = 'monitor-4'; }), 'ESQUEMA');
  for (const v of ['monitor-3', 'monitor-2', 'monitor-1', 'monitor-5', 'monitor-7', 'Monitor-6', 'monitor-6 ']) assert.equal(codigo((m) => { m.esquema = v; }), 'ESQUEMA', v);
});

// ---- contadores.trabajando_roles ----
test('trabajando_roles: falta el campo (CAMPO) o no es una lista (TIPO)', () => {
  assert.equal(codigo((m) => { delete m.contadores.trabajando_roles; }), 'CAMPO');
  assert.equal(codigo((m) => { m.contadores.trabajando_roles = 'Líder de Fábrica'; }), 'TIPO');
  assert.equal(codigo((m) => { m.contadores.trabajando_roles = null; }), 'TIPO');
});

test('trabajando_roles: un nombre fuera de la lista cerrada es LISTA (también la clave interna del rol) y uno que no es texto, TIPO', () => {
  assert.equal(codigo((m) => { m.contadores.trabajando_roles = ['Revisor', 'Líder de Fábrica']; }), 'LISTA');
  assert.equal(codigo((m) => { m.contadores.trabajando_roles = ['lider', 'Líder de Fábrica']; }), 'LISTA');
  assert.equal(codigo((m) => { m.contadores.trabajando_roles = ['líder de fábrica', 'CEO IDC']; }), 'LISTA');
  assert.equal(codigo((m) => { m.contadores.trabajando_roles = [7, 'Líder de Fábrica']; }), 'TIPO');
  assert.equal(codigo((m) => { m.contadores.trabajando_roles = [null, 'Líder de Fábrica']; }), 'TIPO');
});

test('trabajando_roles: un nombre repetido es CONDICION', () => {
  assert.equal(codigo((m) => { m.contadores.trabajando_roles = ['Líder de Fábrica', 'Líder de Fábrica']; }), 'CONDICION');
});

test('trabajando_roles: el largo debe ser exactamente min(trabajando, tope): de menos y de más dan CONDICION', () => {
  assert.equal(codigo((m) => { m.contadores.trabajando_roles = ['Líder de Fábrica']; }), 'CONDICION', 'trabajando 2 con un solo nombre');
  assert.equal(codigo((m) => { m.contadores.trabajando_roles = ['Líder de Fábrica', 'CEO IDC', 'Fábrica PI']; }), 'CONDICION', 'trabajando 2 con tres nombres');
  assert.equal(codigo((m) => { m.contadores.trabajando = 0; }), 'CONDICION', 'trabajando 0 con dos nombres');
  assert.equal(codigo((m) => { m.contadores.trabajando = 0; m.contadores.trabajando_roles = []; }), 'OK', 'trabajando 0 con lista vacía');
});

test('trabajando_roles: con más trabajando que el tope, la lista trae exactamente el tope; pasar del tope es RANGO', () => {
  assert.equal(codigo((m) => { m.contadores.trabajando = CONTEO_ALTO; m.contadores.trabajando_roles = [...NOMBRES]; }), 'OK', 'todos los roles, con el conteo por encima del tope');
  assert.equal(codigo((m) => { m.contadores.trabajando = CONTEO_ALTO; m.contadores.trabajando_roles = NOMBRES.slice(1); }), 'CONDICION', 'un nombre menos que el tope');
  assert.equal(codigo((m) => { m.contadores.trabajando = CONTEO_ALTO; m.contadores.trabajando_roles = [...NOMBRES, NOMBRES[0]]; }), 'RANGO', 'un nombre más que el tope');
  assert.equal(codigo((m) => { m.contadores.trabajando = MONITOR_TRABAJANDO_ROLES_MAX; m.contadores.trabajando_roles = [...NOMBRES]; }), 'OK', 'justo en el tope');
});

test('trabajando_roles: trabajando sigue siendo un entero ≥ 0 (decimal TIPO, negativo RANGO)', () => {
  assert.equal(codigo((m) => { m.contadores.trabajando = 1.5; }), 'TIPO');
  assert.equal(codigo((m) => { m.contadores.trabajando = -1; }), 'RANGO');
});

// ---- proyectos[].hito ----
test('hito: obligatorio (CAMPO); con fecha válida o con null pasa; una fecha que no existe en el calendario es FORMATO', () => {
  assert.equal(codigo(enProyecto('009', () => ({ hito: HITO_INVENTADO }))), 'OK');
  assert.equal(codigo(enProyecto('009', () => ({ hito: null }))), 'OK');
  assert.equal(codigo((m) => { m.proyectos = m.proyectos.map(({ hito: _quitado, ...p }) => p); }), 'CAMPO');
  assert.equal(codigo(enProyecto('009', () => ({ hito: '2026-02-31' }))), 'FORMATO');
  assert.equal(codigo(enProyecto('009', () => ({ hito: '2026-12-10T09:00' }))), 'FORMATO');
  assert.equal(codigo(enProyecto('009', () => ({ hito: '' }))), 'FORMATO');
});

// ---- proyectos[].version ----
test('version: obligatoria (CAMPO); en 008 pasa con 12 hex minúsculas o con null', () => {
  assert.equal(codigo(enProyecto('008', () => ({ version: VERSION_INVENTADA }))), 'OK');
  assert.equal(codigo(enProyecto('008', () => ({ version: null }))), 'OK');
  assert.equal(codigo((m) => { m.proyectos = m.proyectos.map(({ version: _quitada, ...p }) => p); }), 'CAMPO');
});

test('version: con un formato distinto de 12 hex minúsculas es FORMATO (corta, larga, mayúsculas, no hex, el sha completo) y un número es TIPO', () => {
  const malas = [VERSION_INVENTADA.slice(1), `${VERSION_INVENTADA}0`, VERSION_INVENTADA.toUpperCase(), 'zzzzzzzzzzzz', VERSION_INVENTADA.repeat(4).slice(0, 40), '', 'local'];
  for (const v of malas) assert.equal(codigo(enProyecto('008', () => ({ version: v }))), 'FORMATO', v);
  assert.equal(codigo(enProyecto('008', () => ({ version: 7 }))), 'TIPO');
});

test('version: fuera de 008 solo se admite null; con valor es CONDICION', () => {
  for (const id of ['002', '006', '007', '009', 'i1', 'c1', 'v1']) {
    assert.equal(codigo(enProyecto(id, () => ({ version: VERSION_INVENTADA }))), 'CONDICION', id);
    assert.equal(codigo(enProyecto(id, () => ({ version: null }))), 'OK', id);
  }
});

// ---- etapa.hace_min ----
test('etapa.hace_min: obligatorio (CAMPO); un entero ≥ 0 con valor pasa, también más allá de las 24 h', () => {
  assert.equal(codigo((m) => { m.proyectos = m.proyectos.map((p) => { const { hace_min: _q, ...etapa } = p.etapa; return { ...p, etapa }; }); }), 'CAMPO');
  assert.equal(codigo(enProyecto('009', (p) => ({ etapa: { ...p.etapa, hace_min: 0 } }))), 'OK');
  assert.equal(codigo(enProyecto('009', (p) => ({ etapa: { ...p.etapa, hace_min: ETAPA_VIGENTE_MIN } }))), 'OK');
  assert.equal(codigo(enProyecto('009', (p) => ({ etapa: { ...p.etapa, hace_min: 2 * MIN_POR_DIA } }))), 'OK', 'la última señal puede tener más de 24 h');
});

test('etapa.hace_min: negativo es RANGO, decimal o texto es TIPO', () => {
  assert.equal(codigo(enProyecto('009', (p) => ({ etapa: { ...p.etapa, hace_min: -1 } }))), 'RANGO');
  assert.equal(codigo(enProyecto('009', (p) => ({ etapa: { ...p.etapa, hace_min: 1.5 } }))), 'TIPO');
  assert.equal(codigo(enProyecto('009', (p) => ({ etapa: { ...p.etapa, hace_min: '4' } }))), 'TIPO');
});

test('etapa.hace_min es null si y solo si valor es null: valor con hace_min null y valor null con hace_min dan CONDICION', () => {
  assert.equal(codigo(enProyecto('009', (p) => ({ etapa: { ...p.etapa, hace_min: null } }))), 'CONDICION');
  assert.equal(codigo(enProyecto('002', (p) => ({ etapa: { ...p.etapa, hace_min: 0 } }))), 'CONDICION');
  assert.equal(codigo(enProyecto('002', (p) => ({ etapa: { ...p.etapa, hace_min: null } }))), 'OK');
});

test('etapa DESPLIEGUE: se admite en 008 y en 009 (con origen dato) y sigue rechazada fuera de ellos', () => {
  const despliegue = (p) => ({ etapa: { valor: 'DESPLIEGUE', origen: 'dato', hace_min: p.etapa.hace_min ?? 0 } });
  assert.equal(codigo(enProyecto('008', despliegue)), 'OK');
  assert.equal(codigo(enProyecto('009', despliegue)), 'OK');
  assert.equal(codigo(enProyecto('002', despliegue)), 'CONDICION');
  assert.equal(codigo(enProyecto('i1', despliegue)), 'CONDICION');
  assert.equal(codigo(enProyecto('008', () => ({ etapa: { valor: 'DESPLIEGUE', origen: 'inferido', hace_min: 1 } }))), 'CONDICION', 'DESPLIEGUE es dato');
});

// ---- tokens.ultimos_60_min ----
test('ultimos_60_min: obligatorio en las cifras completas (CAMPO) y no es null (TIPO) ni una lista de otra cosa', () => {
  assert.equal(codigo((m) => { delete m.tokens.ultimos_60_min; }), 'CAMPO');
  assert.equal(codigo((m) => { m.tokens.ultimos_60_min = null; }), 'TIPO');
  assert.equal(codigo((m) => { m.tokens.ultimos_60_min = 'x'; }), 'TIPO');
  assert.equal(codigo((m) => { m.tokens.ultimos_60_min = base().tokens.ultimos_60_min.map((v, i) => (i === 7 ? null : v)); }), 'TIPO');
});

test('ultimos_60_min: no va en «calculando» ni acompaña a tokens null; el largo exacto es 60 (59 y 61 dan RANGO)', () => {
  assert.equal(codigo((m) => { m.tokens = { fuente: 'claude-code-mac', calculando: true, ultimos_60_min: base().tokens.ultimos_60_min }; }), 'CAMPO');
  assert.equal(codigo((m) => { m.tokens = { fuente: 'claude-code-mac', calculando: true }; }), 'OK');
  assert.equal(codigo((m) => { m.tokens.ultimos_60_min = m.tokens.ultimos_60_min.slice(1); }), 'RANGO');
  assert.equal(codigo((m) => { m.tokens.ultimos_60_min = [...m.tokens.ultimos_60_min, 1]; }), 'RANGO');
  assert.equal(codigo((m) => { m.tokens.ultimos_60_min = []; }), 'RANGO');
});

test('ultimos_60_min: sin regla cruzada con ahora_por_minuto: una serie que no termina en ese valor, o toda en cero, pasa', () => {
  assert.equal(codigo((m) => { m.tokens.ultimos_60_min = Array(TOKENS_MINUTOS).fill(0); }), 'OK');
  assert.equal(codigo((m) => { m.tokens.ahora_por_minuto += 2; m.tokens.por_rol.ahora.lider += 2; }), 'OK', 'cambiar solo ahora_por_minuto no rompe la serie');
});
