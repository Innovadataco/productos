// Validador portable `monitor-6` (por_rol viene de monitor-4): `tokens.por_rol` (MONITOR-CONTRATO.md v0.6) y el evento CONSUMO_ANORMAL. Datos inventados.
import test from 'node:test';
import fs from 'node:fs';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { validarMonitor } from '../../sitio/esquema/validar-monitor.mjs';
import { MONITOR_VERSION, ROLES_TOKENS, LISTAS_MONITOR, MONITOR_TOKENS_MAX } from '../../sitio/esquema/monitor-esquema.mjs';
import { ROLES } from '../../recolector/constantes.mjs';

const FIXTURE = fs.readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
const md5 = (dato) => crypto.createHash('md5').update(dato).digest('hex');
const base = () => JSON.parse(FIXTURE);
const validar = (m) => validarMonitor(JSON.stringify(m));
/** Aplica `cambio` a una copia del fixture y devuelve el código de rechazo (o 'OK'). */
const codigo = (cambio) => {
  const m = base();
  cambio(m.tokens.por_rol, m);
  const r = validar(m);
  return r.ok ? 'OK' : r.codigo;
};

test('monitor-6: el fixture del contrato pasa tal cual y trae por_rol completo', () => {
  const r = validarMonitor(FIXTURE);
  assert.equal(r.ok, true, r.codigo);
  assert.equal(MONITOR_VERSION, 'monitor-6');
  const p = r.monitor.tokens.por_rol;
  assert.equal(p.dias.length, 60);
  assert.equal(p.hoy_por_hora.length, 24);
  assert.equal(p.umbral_veces, 5);
  assert.deepEqual([...p.sin_base], ['fabrica_cerebro']);
});

test('monitor-6: la copia del fixture es la del contrato, byte a byte (md5)', () => {
  assert.equal(md5(FIXTURE), '26e735acc693d545b5bbd0f219d592db');
});

test('monitor-6: monitor-5, monitor-4, monitor-3, monitor-2 y monitor-1 se rechazan con ESQUEMA', () => {
  for (const v of ['monitor-5', 'monitor-4', 'monitor-3', 'monitor-2', 'monitor-1']) {
    const m = base();
    m.esquema = v;
    assert.equal(validar(m).codigo, 'ESQUEMA', v);
  }
});

test('la lista de roles de por_rol es la del recolector más «otras» (sin duplicar el código)', () => {
  assert.deepEqual([...ROLES_TOKENS].sort(), [...ROLES, 'otras'].sort());
  assert.deepEqual([...LISTAS_MONITOR.rol_tokens], [...ROLES_TOKENS]);
});

test('el evento CONSUMO_ANORMAL entra por las reglas de eventos; un tipo desconocido da LISTA', () => {
  assert.equal(codigo((_, m) => { m.eventos[0] = { ...m.eventos[0], tipo: 'CONSUMO_ANORMAL' }; }), 'OK');
  assert.equal(codigo((_, m) => { m.eventos[0] = { ...m.eventos[0], tipo: 'CONSUMO_RARO' }; }), 'LISTA');
  assert.equal(codigo((_, m) => { m.eventos[0] = { ...m.eventos[0], tipo: 'CONSUMO_ANORMAL', titulo: 'ruta /Users/x/y' }; }), 'CONDICION');
});

test('por_rol es obligatorio con tokens completo (CAMPO) y no acompaña a «calculando»', () => {
  assert.equal(codigo((_, m) => { delete m.tokens.por_rol; }), 'CAMPO');
  assert.equal(codigo((p, m) => { m.tokens = { fuente: 'claude-code-mac', calculando: true, por_rol: p }; }), 'CAMPO');
  assert.equal(codigo((_, m) => { m.tokens = { fuente: 'claude-code-mac', calculando: true }; }), 'OK');
  assert.equal(codigo((_, m) => { m.tokens = null; }), 'OK');
});

test('clave de más en por_rol, en un día o en una alerta: CAMPO; campo faltante (incluido sin_base): CAMPO', () => {
  assert.equal(codigo((p) => { p.extra = 1; }), 'CAMPO');
  assert.equal(codigo((p) => { p.dias[0].extra = 1; }), 'CAMPO');
  assert.equal(codigo((p) => { p.alertas[0].extra = 1; }), 'CAMPO');
  assert.equal(codigo((p) => { delete p.umbral_veces; }), 'CAMPO');
  assert.equal(codigo((p) => { delete p.sin_base; }), 'CAMPO');
});

test('rol fuera de la lista cerrada en ahora, hoy_por_hora, dias, alertas o sin_base: LISTA', () => {
  assert.equal(codigo((p) => { p.ahora.intruso = p.ahora.lider; delete p.ahora.lider; }), 'LISTA');
  assert.equal(codigo((p) => { p.hoy_por_hora[0].intruso = p.hoy_por_hora[0].lider; delete p.hoy_por_hora[0].lider; }), 'LISTA');
  assert.equal(codigo((p) => { p.dias[59].roles.intruso = p.dias[59].roles.lider; delete p.dias[59].roles.lider; }), 'LISTA');
  assert.equal(codigo((p) => { p.alertas[0].rol = 'intruso'; }), 'LISTA');
  assert.equal(codigo((p) => { p.sin_base = ['intruso']; }), 'LISTA');
});

test('la palabra «sesion» (sin tildes, cualquier caso) en una clave o un valor de por_rol: CONDICION', () => {
  assert.equal(codigo((p) => { p.sesion = 1; }), 'CONDICION');
  assert.equal(codigo((p) => { p.dias[3].roles['SESIÓN'] = [1, 0, 0, 0]; }), 'CONDICION');
  assert.equal(codigo((p) => { p.alertas[0].hora = 'Sesion'; }), 'CONDICION');
  assert.equal(codigo((p) => { p.sin_base = ['sesion_ab']; }), 'CONDICION');
});

test('tope 2^50: 2^50 + 1 da RANGO en «ahora», en un tipo y en una alerta', () => {
  assert.equal(MONITOR_TOKENS_MAX, 2 ** 50);
  assert.equal(codigo((p) => { p.ahora.lider = 2 ** 50 + 1; }), 'RANGO');
  assert.equal(codigo((p) => { p.hoy_por_hora[0].lider[3] = 2 ** 50 + 1; }), 'RANGO');
  assert.equal(codigo((p) => { p.alertas[0].tokens = 2 ** 50 + 1; }), 'RANGO');
});

test('un tipo con menos o más de 4 enteros da RANGO; negativo RANGO; decimal o texto TIPO', () => {
  assert.equal(codigo((p) => { p.hoy_por_hora[0].lider = [1, 2, 3]; }), 'RANGO');
  assert.equal(codigo((p) => { p.hoy_por_hora[0].lider = [1, 2, 3, 4, 5]; }), 'RANGO');
  assert.equal(codigo((p) => { p.hoy_por_hora[0].lider[0] = -1; }), 'RANGO');
  assert.equal(codigo((p) => { p.hoy_por_hora[0].lider[0] = 1.5; }), 'TIPO');
  assert.equal(codigo((p) => { p.hoy_por_hora[0].lider[0] = '1'; }), 'TIPO');
});

test('un rol con los 4 tipos en cero no va (CONDICION); «ahora» en 0 tampoco', () => {
  assert.equal(codigo((p) => { p.hoy_por_hora[0].otras = [0, 0, 0, 0]; }), 'CONDICION');
  assert.equal(codigo((p) => { p.dias[0].roles.otras = [0, 0, 0, 0]; }), 'CONDICION');
  assert.equal(codigo((p) => { p.ahora.otras = 0; }), 'CONDICION');
});

test('dias: distinto de 60 da RANGO; no consecutivos, repetidos o que no terminan hoy dan CONDICION', () => {
  assert.equal(codigo((p) => { p.dias.shift(); }), 'RANGO');
  assert.equal(codigo((p) => { p.dias.push({ fecha: '2026-12-18', roles: {} }); }), 'RANGO');
  assert.equal(codigo((p) => { p.dias[10].fecha = p.dias[11].fecha; }), 'CONDICION');
  assert.equal(codigo((p) => { [p.dias[10], p.dias[11]] = [p.dias[11], p.dias[10]]; }), 'CONDICION');
  assert.equal(codigo((p) => { p.dias[59].fecha = '2026-12-18'; }), 'CONDICION');
  assert.equal(codigo((p) => { p.dias[0].fecha = 'ayer'; }), 'FORMATO');
});

test('dias cruza el cambio de mes (30-11 y 1-12 presentes) y sigue consecutivo', () => {
  const fechas = base().tokens.por_rol.dias.map((d) => d.fecha);
  assert.equal(fechas.includes('2026-11-30') && fechas.includes('2026-12-01'), true);
  assert.equal(validar(base()).ok, true);
});

test('sumas: cada hora de hoy_por_hora = hoy.por_hora[h] y cada tipo de las 24 = hoy.clases', () => {
  assert.equal(codigo((p) => { p.hoy_por_hora[5].lider[0] += 1; }), 'CONDICION');
  // la suma de la hora cuadra, pero el tipo no
  assert.equal(codigo((p) => { p.hoy_por_hora[5].lider[0] += 1; p.hoy_por_hora[5].lider[1] -= 1; }), 'CONDICION');
  assert.equal(codigo((p) => { p.hoy_por_hora[10] = { lider: [1, 0, 0, 0] }; }), 'CONDICION');
});

test('sumas: el último día = hoy.total y los días del mes desde completo_desde = mes.por_dia', () => {
  assert.equal(codigo((p) => { p.dias[59].roles.lider[0] += 1; }), 'CONDICION');
  assert.equal(codigo((p) => { p.dias[58].roles.lider[0] += 1; }), 'CONDICION');
  assert.equal(codigo((p) => { p.dias[58].roles = {}; }), 'CONDICION');
});

test('un día antes de completo_desde no puede traer datos; completo_desde es fecha o null y ≤ hoy', () => {
  assert.equal(codigo((p) => { p.dias[10].roles = { lider: [1, 0, 0, 0] }; }), 'CONDICION');
  assert.equal(codigo((p) => { p.completo_desde = 'pronto'; }), 'FORMATO');
  assert.equal(codigo((p) => { p.completo_desde = '2026-12-18'; }), 'CONDICION');
  assert.equal(codigo((p) => { p.completo_desde = 7; }), 'TIPO');
});

test('completo_desde null: solo el día de hoy trae datos y nada se inventa antes', () => {
  const sinHistoria = (p) => {
    p.completo_desde = null;
    for (const d of p.dias.slice(0, 59)) d.roles = {};
    p.sin_base = [];
    p.alertas = [];
  };
  assert.equal(codigo(sinHistoria), 'OK');
  assert.equal(codigo((p) => { p.completo_desde = null; }), 'CONDICION');
});

test('ahora: suma = ahora_por_minuto con holgura de ± el número de roles; fuera de eso, CONDICION', () => {
  assert.equal(codigo((p) => { p.ahora.lider += 2; }), 'OK');
  assert.equal(codigo((p) => { p.ahora.lider += 3; }), 'CONDICION');
  assert.equal(codigo((p) => { p.ahora.lider -= 3; }), 'CONDICION');
  assert.equal(codigo((p) => { p.ahora = {}; }), 'CONDICION');
  assert.equal(codigo((p, m) => { p.ahora = {}; m.tokens.ahora_por_minuto = 0; }), 'OK');
});

test('umbral_veces: entero ≥ 2 (1 da RANGO, decimal TIPO) y la alerta debe alcanzarlo', () => {
  assert.equal(codigo((p) => { p.umbral_veces = 2; }), 'OK');
  assert.equal(codigo((p) => { p.umbral_veces = 1; }), 'RANGO');
  assert.equal(codigo((p) => { p.umbral_veces = 2.5; }), 'TIPO');
  assert.equal(codigo((p) => { p.umbral_veces = 6; }), 'CONDICION');
});

test('alertas: veces con un decimal y coherente con tokens/promedio; hora con formato; promedio entero ≥ 1', () => {
  assert.equal(codigo((p) => { p.alertas[0].veces = 5.25; }), 'FORMATO');
  assert.equal(codigo((p) => { p.alertas[0].veces = 4.9; }), 'CONDICION');
  assert.equal(codigo((p) => { p.alertas[0].veces = 9.9; }), 'CONDICION');
  assert.equal(codigo((p) => { p.alertas[0].hora = '2026-12-17 23:00'; }), 'FORMATO');
  assert.equal(codigo((p) => { p.alertas[0].hora = '2026-12-17T24'; }), 'FORMATO');
  assert.equal(codigo((p) => { p.alertas[0].promedio = 1.5; }), 'TIPO');
  assert.equal(codigo((p) => { p.alertas[0].promedio = 0; }), 'CONDICION');
});

test('alertas: `promedio` va redondeado a un entero y `veces` a un decimal: el cociente puede moverse medio token y medio decimal', () => {
  assert.equal(codigo((p) => { p.alertas[0].promedio = 175963; }), 'OK'); // el promedio real era 175962,86
  assert.equal(codigo((p) => { p.alertas[0].promedio = 183000; p.alertas[0].veces = 5; }), 'OK'); // 915002 / 183000 = 5,00001
  assert.equal(codigo((p) => { p.alertas[0].veces = 5.3; }), 'CONDICION');
  assert.equal(codigo((p) => { p.alertas[0].veces = 5.1; }), 'CONDICION');
});

test('alertas: dentro de los últimos 7 días, no en el futuro, sin repetir (rol, hora)', () => {
  assert.equal(codigo((p) => { p.alertas[0].hora = '2026-12-18T00'; }), 'CONDICION');
  assert.equal(codigo((p) => { p.alertas[0].hora = '2026-12-09T05'; }), 'CONDICION');
  assert.equal(codigo((p) => { p.alertas.push({ ...p.alertas[0] }); }), 'CONDICION');
});

test('alertas de hoy: sus tokens son los de esa hora y rol en hoy_por_hora', () => {
  assert.equal(codigo((p) => { p.alertas[0].tokens += 1; }), 'CONDICION');
});

test('sin_base: roles de la lista sin repetir, con consumo en los últimos días y sin alerta propia', () => {
  assert.equal(codigo((p) => { p.sin_base = ['fabrica_cerebro', 'fabrica_cerebro']; }), 'CONDICION');
  assert.equal(codigo((p) => { p.sin_base = ['lider']; }), 'CONDICION');
  assert.equal(codigo((p) => { p.sin_base = []; }), 'OK');
  assert.equal(codigo((p) => { p.sin_base = 'lider'; }), 'TIPO');
});
