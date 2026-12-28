// Validador portable `monitor-4` (MONITOR-CONTRATO.md v0.7): `tokens.por_rol.otras_hoy` = lo de `otras` de HOY partido en tareas programadas y sin rol,
// solo conteos. Datos inventados. Mutantes que ponen estas pruebas en rojo (probados en una copia):
//  - `otras_hoy` fuera de POR_ROL en `validar-monitor.mjs` (o opcional): fallan «el fixture» y los CAMPO;
//  - `porRolCuadra` sin la regla `otrasHoyCuadra` de `validar-por-rol.mjs`: fallan las pruebas de la suma;
//  - `otras_hoy` con un entero distinto de `tokensEntero()` (por ejemplo, sin tope o con decimales): fallan RANGO y TIPO.
import test from 'node:test';
import fs from 'node:fs';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { validarMonitor } from '../../sitio/esquema/validar-monitor.mjs';

const FIXTURE = fs.readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
const FIXTURE_SITIO = fs.readFileSync(new URL('../sitio/fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
const md5 = (dato) => crypto.createHash('md5').update(dato).digest('hex');
const base = () => JSON.parse(FIXTURE);
const validar = (m) => validarMonitor(JSON.stringify(m));
const HORA_DE_HOY = 22; // una hora sin consumo en el fixture, anterior a la de `generado` (23)
const SALIDA = 3;
const ENTRADA = 2;
const ESCRITA = 4;
const LEIDA = 5;
const TOTAL_OTRAS = SALIDA + ENTRADA + ESCRITA + LEIDA;

/** El fixture con `otras` de hoy > 0 (cuadrado con hoy, mes y el ultimo dia) y `otras_hoy` dado. */
function conOtras(tareas, sinRol) {
  const m = base();
  const t = m.tokens;
  const tipos = [SALIDA, ENTRADA, ESCRITA, LEIDA];
  t.por_rol.hoy_por_hora[HORA_DE_HOY] = { otras: tipos };
  t.por_rol.dias[59].roles.otras = [...tipos];
  t.hoy.por_hora[HORA_DE_HOY] += TOTAL_OTRAS;
  t.hoy.total += TOTAL_OTRAS;
  t.mes.total += TOTAL_OTRAS;
  t.mes.por_dia[16] += TOTAL_OTRAS;
  [['salida', SALIDA], ['entrada', ENTRADA], ['cache_escrita', ESCRITA], ['cache_leida', LEIDA]].forEach(([c, n]) => { t.hoy.clases[c] += n; });
  t.por_rol.otras_hoy = { tareas_programadas: { conversaciones: tareas[0], tokens: tareas[1] }, sin_rol: { conversaciones: sinRol[0], tokens: sinRol[1] } };
  return m;
}
const codigoDe = (m) => { const r = validar(m); return r.ok ? 'OK' : r.codigo; };
/** Aplica `cambio` a una copia del fixture (sin `otras` hoy) y devuelve el codigo de rechazo (o 'OK'). */
const codigo = (cambio) => { const m = base(); cambio(m.tokens.por_rol.otras_hoy, m); return codigoDe(m); };

test('otras_hoy: el fixture del contrato v0.7 (md5 e4a18b30...) pasa tal cual, en las dos copias, y trae otras_hoy en ceros', () => {
  assert.equal(md5(FIXTURE), 'e4a18b30047a430f8a179220e21922cf');
  assert.equal(md5(FIXTURE_SITIO), 'e4a18b30047a430f8a179220e21922cf');
  const r = validarMonitor(FIXTURE);
  assert.equal(r.ok, true, r.codigo);
  assert.deepEqual(JSON.parse(JSON.stringify(r.monitor.tokens.por_rol.otras_hoy)), { tareas_programadas: { conversaciones: 0, tokens: 0 }, sin_rol: { conversaciones: 0, tokens: 0 } });
});

test('otras_hoy: con otras de hoy > 0, la suma de tareas_programadas y sin_rol cuadra con los 4 tipos de otras y pasa', () => {
  assert.equal(codigoDe(conOtras([2, 6], [1, TOTAL_OTRAS - 6])), 'OK');
  assert.equal(codigoDe(conOtras([0, 0], [3, TOTAL_OTRAS])), 'OK', 'todo sin rol');
  assert.equal(codigoDe(conOtras([3, TOTAL_OTRAS], [0, 0])), 'OK', 'todo de tareas');
});

test('otras_hoy: una suma que no cuadra con otras de hoy da CONDICION (de mas, de menos, en ceros con otras > 0 y con otras en 0)', () => {
  assert.equal(codigoDe(conOtras([2, 6], [1, TOTAL_OTRAS - 5])), 'CONDICION', 'de mas');
  assert.equal(codigoDe(conOtras([2, 6], [1, TOTAL_OTRAS - 7])), 'CONDICION', 'de menos');
  assert.equal(codigoDe(conOtras([0, 0], [0, 0])), 'CONDICION', 'otras tiene consumo y otras_hoy dice 0');
  assert.equal(codigo((o) => { o.sin_rol.tokens = 1; }), 'CONDICION', 'otras de hoy es 0 y otras_hoy dice 1');
  assert.equal(codigo((o) => { o.tareas_programadas.tokens = 1; o.sin_rol.tokens = 1; }), 'CONDICION');
});

test('otras_hoy: es obligatorio y de forma exacta: falta o clave de mas da CAMPO (tambien dentro de cada grupo)', () => {
  assert.equal(codigo((_, m) => { delete m.tokens.por_rol.otras_hoy; }), 'CAMPO');
  assert.equal(codigo((o) => { o.extra = 1; }), 'CAMPO');
  assert.equal(codigo((o) => { delete o.tareas_programadas; }), 'CAMPO');
  assert.equal(codigo((o) => { delete o.sin_rol; }), 'CAMPO');
  assert.equal(codigo((o) => { o.tareas_programadas.extra = 1; }), 'CAMPO');
  assert.equal(codigo((o) => { o.sin_rol.extra = 1; }), 'CAMPO');
  assert.equal(codigo((o) => { delete o.tareas_programadas.conversaciones; }), 'CAMPO');
  assert.equal(codigo((o) => { delete o.sin_rol.tokens; }), 'CAMPO');
  assert.equal(codigo((o) => { o.tareas_programadas['nombre-de-tarea-inventada'] = 1; }), 'CAMPO', 'ni el nombre de una tarea como clave');
});

test('otras_hoy: negativo es RANGO, decimal o texto es TIPO (en conversaciones y en tokens)', () => {
  for (const [grupo, campo] of [['tareas_programadas', 'conversaciones'], ['tareas_programadas', 'tokens'], ['sin_rol', 'conversaciones'], ['sin_rol', 'tokens']]) {
    assert.equal(codigo((o) => { o[grupo][campo] = -1; }), 'RANGO', `${grupo}.${campo} negativo`);
    assert.equal(codigo((o) => { o[grupo][campo] = 1.5; }), 'TIPO', `${grupo}.${campo} decimal`);
    assert.equal(codigo((o) => { o[grupo][campo] = 'nombre-de-tarea-inventada'; }), 'TIPO', `${grupo}.${campo} texto`);
    assert.equal(codigo((o) => { o[grupo][campo] = null; }), 'TIPO', `${grupo}.${campo} nulo`);
  }
  assert.equal(codigo((o) => { o.sin_rol.tokens = 2 ** 50 + 1; }), 'RANGO', 'el tope de los tokens es el mismo 2^50');
  assert.equal(codigo((o) => { o.tareas_programadas = 'nombre-de-tarea-inventada'; }), 'TIPO');
  assert.equal(codigo(() => {}), 'OK', 'control: el fixture sin cambios pasa');
});

test('otras_hoy: no acompana a «calculando» (CAMPO) y la palabra «sesion» en una clave o un valor del grupo da CONDICION (contieneSesion sigue activo)', () => {
  assert.equal(codigo((o, m) => { m.tokens = { fuente: 'claude-code-mac', calculando: true, otras_hoy: o }; }), 'CAMPO');
  assert.equal(codigo((o) => { o.sesion = 1; }), 'CONDICION');
  assert.equal(codigo((o) => { o.sin_rol.sesion_inventada = 1; }), 'CONDICION');
  assert.equal(codigo((o) => { o.sin_rol.tokens = 'Sesión'; }), 'CONDICION');
});
