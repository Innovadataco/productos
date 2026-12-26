// @ts-check
/** Modelo puro del panel por rol: rangos, agregación por rol y tipo, interruptor sin lectura de caché, días sin datos completos, desglose y alertas. Datos inventados. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RANGOS, MODOS, modeloRol } from '../../sitio/app/tokens-rol-modelo.mjs';
import { leerPorRol } from '../../sitio/app/tokens-rol-lectura.mjs';

const MILLON = 10 ** 6;
const HOY = '2026-12-17';
/** @param {string} f @param {number} n */
const menos = (f, n) => { const d = new Date(`${f}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };

/**
 * Un `por_rol` ya leído, de 60 días que terminan en HOY. `dias` y `horas` solo traen lo que se quiere: lo demás va vacío.
 * @param {{dias?: Record<string, Record<string, number[]>>, horas?: Record<number, Record<string, number[]>>, completo?: string | null, alertas?: any[], sinBase?: string[], ahora?: Record<string, number>}} [o]
 */
function armar(o = {}) {
  const dias = Array.from({ length: 60 }, (_, i) => { const fecha = menos(HOY, 59 - i); return { fecha, roles: o.dias?.[fecha] ?? {} }; });
  const horas = Array.from({ length: 24 }, (_, h) => o.horas?.[h] ?? {});
  // `otras_hoy` cuadra con `otras` del último día: todo lo que haya va como «sin rol reconocible».
  const otrasHoy = (dias[59].roles.otras ?? []).reduce((/** @type {number} */ s, /** @type {number} */ x) => s + x, 0);
  const sinRol = { conversaciones: otrasHoy > 0 ? 1 : 0, tokens: otrasHoy };
  const crudo = { completo_desde: o.completo === undefined ? '2026-12-12' : o.completo, umbral_veces: 5, ahora: o.ahora ?? {}, hoy_por_hora: horas, dias, alertas: o.alertas ?? [], sin_base: o.sinBase ?? [], otras_hoy: { tareas_programadas: { conversaciones: 0, tokens: 0 }, sin_rol: sinRol } };
  return /** @type {NonNullable<ReturnType<typeof leerPorRol>>} */ (leerPorRol(crudo));
}
const entradas = { hoy: HOY, hora: 10 };
/** @param {ReturnType<typeof leerPorRol>} p @param {string} rango @param {string} [modo] */
const modelo = (p, rango, modo = 'todo') => modeloRol(p, { ...entradas, rango, modo });

const BASE = armar({
  dias: {
    '2026-12-17': { lider: [100, 0, 100, 800], ceo_idc: [50, 0, 50, 400] },
    '2026-12-16': { lider: [200, 0, 200, 1600] },
    '2026-12-13': { lider: [10, 0, 10, 80], fabrica_pi: [5, 0, 5, 40] },
    '2026-12-11': { lider: [999, 999, 999, 999] },
  },
  horas: { 9: { lider: [40, 0, 40, 320] }, 10: { lider: [60, 0, 60, 480], ceo_idc: [50, 0, 50, 400] } },
  ahora: { lider: 700, ceo_idc: 300 },
});

test('RANGOS y MODOS: los cinco rangos del Líder y los dos modos, con sus nombres', () => {
  assert.deepEqual(RANGOS.map((r) => r.id), ['hoy', 'd7', 'mes', 'm1', 'm2']);
  assert.deepEqual(RANGOS.map((r) => r.nombre), ['Hoy', '7 días', 'Mes actual', '1 mes', '2 meses']);
  assert.deepEqual([...MODOS], ['todo', 'sin']);
});

test('rangos: cuántas columnas da cada uno (hoy por hora; 7, mes actual, 30 y 60 días)', () => {
  assert.equal(modelo(BASE, 'hoy').columnas.length, 24);
  assert.equal(modelo(BASE, 'd7').columnas.length, 7);
  assert.equal(modelo(BASE, 'mes').columnas.length, 17);
  assert.equal(modelo(BASE, 'm1').columnas.length, 30);
  assert.equal(modelo(BASE, 'm2').columnas.length, 60);
  assert.deepEqual(modelo(BASE, 'd7').columnas.map((c) => c.etiqueta).slice(0, 2), ['11-12', '12-12']);
  assert.equal(modelo(BASE, 'm2').columnas.at(-1)?.hoy, true);
});

test('agregación por rol: la cifra del rango suma solo los días con datos completos y nunca los anteriores', () => {
  const m = modelo(BASE, 'd7');
  // 17: 1500 + 16: 2000 + 13: 150 + 12: 0 (el 11 no tiene datos completos y no cuenta)
  assert.equal(m.cifraRango.valor, 1500 + 2000 + 150);
  assert.equal(m.cifraHoy.valor, 1500);
  assert.deepEqual(m.filas.map((f) => f.rol), ['lider', 'ceo_idc', 'fabrica_pi']);
});

test('días sin datos completos: salen marcados `sin`, sin segmentos y sin total, nunca en 0', () => {
  const m = modelo(BASE, 'd7');
  const antes = m.columnas.find((c) => c.etiqueta === '11-12');
  assert.equal(antes?.sin, true);
  assert.equal(antes?.segmentos.length, 0);
  assert.equal(antes?.total, null);
  assert.match(antes?.desglose[0].texto ?? '', /sin datos completos/);
  const desde = m.columnas.find((c) => c.etiqueta === '13-12');
  assert.equal(desde?.sin, false);
  assert.equal(desde?.total, 150);
  assert.equal(m.columnas.find((c) => c.etiqueta === '12-12')?.sin, true, '12-12 está cerrado y vacío: es un hueco, no un 0');
});

test('aviso: dice «Sin datos completos antes del <fecha>: la cifra cuenta desde ese día» solo si el rango empieza antes', () => {
  assert.equal(modelo(BASE, 'd7').aviso, 'Sin datos completos antes del 12-12: la cifra cuenta desde ese día.');
  assert.equal(modelo(BASE, 'm2').aviso, 'Sin datos completos antes del 12-12: la cifra cuenta desde ese día.');
  assert.equal(modelo(BASE, 'hoy').aviso, null);
  assert.equal(modelo(armar({ completo: '2026-12-01' }), 'd7').aviso, null);
  assert.equal(modelo(BASE, 'd7').cifraRango.unidad, 'del 12-12 al 17-12');
});

test('completo_desde null: ningún día anterior a hoy cuenta y hoy sí', () => {
  const m = modelo(armar({ completo: null, dias: { '2026-12-17': { lider: [1, 0, 0, 0] }, '2026-12-16': { lider: [9, 0, 0, 0] } } }), 'd7');
  assert.equal(m.cifraRango.valor, 1);
  assert.equal(m.columnas.filter((c) => c.sin).length, 6);
});

test('rango «Hoy»: columnas por hora, la hora actual marcada y las futuras vacías; la cifra es «esta hora»', () => {
  const m = modelo(BASE, 'hoy');
  assert.equal(m.columnas.filter((c) => c.hoy).length, 1);
  assert.equal(m.columnas[10].hoy, true);
  assert.equal(m.columnas[10].etiqueta, '10:00');
  assert.equal(m.columnas[23].total, 0);
  assert.equal(m.cifraRango.rotulo, 'Esta hora');
  assert.equal(m.cifraRango.valor, 600 + 500);
  assert.deepEqual(m.ejes, ['00', '06', '12', '18', '23']);
});

test('tipos: 4 tipos con cifra y %, que suman 100 %; la lectura de caché es casi todo', () => {
  const m = modelo(BASE, 'd7');
  assert.deepEqual(m.tipos.map((t) => t.id), ['salida', 'entrada', 'cache_escrita', 'cache_leida']);
  assert.equal(m.tipos[3].valor, 800 + 400 + 1600 + 80 + 40);
  assert.equal(m.tipos[1].valor, 0);
  assert.equal(m.tipos[0].pct, '10 %');
  assert.equal(m.tipos[1].pct, '0 %');
  assert.equal(m.tipos.reduce((s, t) => s + t.paso, 0) >= 99, true);
});

test('interruptor «Sin lectura de caché»: quita la caché leída de cifras, columnas, filas y barra de tipos', () => {
  const todo = modelo(BASE, 'd7', 'todo');
  const sin = modelo(BASE, 'd7', 'sin');
  assert.equal(sin.cifraHoy.valor, 1500 - 1200);
  assert.equal(sin.cifraRango.valor, todo.cifraRango.valor - todo.tipos[3].valor);
  assert.equal(sin.tipos[3].fuera, true);
  assert.equal(sin.tipos[3].paso, 0);
  assert.equal(sin.tipos[3].pct, '—');
  assert.equal(sin.tipos.slice(0, 3).reduce((s, t) => s + t.paso, 0) >= 99, true);
  assert.equal(sin.columnas.find((c) => c.etiqueta === '17-12')?.total, 300);
  assert.equal(sin.filas[0].rangoValor, 200 + 400 + 20);
  assert.match(sin.columnas.find((c) => c.etiqueta === '17-12')?.desglose[0].texto ?? '', /sin lectura de caché/);
  assert.equal(sin.ahora.length, 2);
});

test('columnas apiladas: los pasos de los segmentos suman el paso de la columna y la mayor ocupa 100', () => {
  const m = modelo(BASE, 'd7');
  const mayor = m.columnas.find((c) => c.etiqueta === '16-12');
  assert.equal(mayor?.segmentos.reduce((s, x) => s + x.paso, 0), 100);
  const otra = m.columnas.find((c) => c.etiqueta === '17-12');
  assert.equal(otra?.segmentos.reduce((s, x) => s + x.paso, 0), 75);
  assert.deepEqual(otra?.segmentos.map((s) => s.rol), ['lider', 'ceo_idc']);
});

test('desglose: total, cada rol, cada tipo con su % y las alertas del día', () => {
  const p = armar({ dias: { '2026-12-17': { lider: [100, 0, 100, 800], ceo_idc: [50, 0, 50, 400] } }, alertas: [{ rol: 'lider', hora: '2026-12-17T09', veces: 5.2, tokens: 900, promedio: 170 }] });
  const lineas = modelo(p, 'd7').columnas.find((c) => c.etiqueta === '17-12')?.desglose ?? [];
  const textos = lineas.map((l) => l.texto);
  assert.match(textos[0], /^17-12 · 0,002 M$/);
  assert.ok(textos.some((t) => t.startsWith('Líder de Fábrica: 0,001 M')));
  assert.ok(textos.some((t) => t.startsWith('CEO IDC: ')));
  assert.ok(textos.some((t) => t.startsWith('Lectura de caché: ') && t.includes('%')));
  assert.ok(textos.some((t) => t.startsWith('Salida (escritos): ')));
  assert.ok(textos.some((t) => t.includes('Consumo anormal') && t.includes('Líder de Fábrica') && t.includes('5,2×')));
  assert.equal(lineas.find((l) => l.texto.includes('Consumo anormal'))?.clase, 'rr-alerta');
});

test('«Ahora» por rol: la lista de los que consumen, de mayor a menor, y su suma', () => {
  const m = modelo(BASE, 'd7');
  assert.deepEqual(m.ahora.map((a) => [a.rol, a.nombre, a.texto]), [['lider', 'Líder de Fábrica', '700'], ['ceo_idc', 'CEO IDC', '300']]);
});

test('filas por rol: orden por consumo del rango, % y barras relativas a la mayor', () => {
  const m = modelo(BASE, 'd7');
  assert.equal(m.filas[0].pasoRango, 100);
  assert.equal(m.filas[0].pasoHoy, Math.round((1000 / 3100) * 100));
  assert.equal(m.filas[1].rol, 'ceo_idc');
  assert.match(m.filas[0].pct, /%$/);
  assert.equal(m.filas[0].nombre, 'Líder de Fábrica');
});

test('porRol vacío en el rango: cifras 0 reales (hay datos completos), sin filas y sin tipos inventados', () => {
  const m = modelo(armar(), 'd7');
  assert.equal(m.cifraRango.valor, 0);
  assert.equal(m.filas.length, 0);
  assert.equal(m.tipos.every((t) => t.pct === '0 %'), true);
});

test('alertas: la franja, la fila y el día se marcan; la leyenda siempre habla de «sin base suficiente para alertar» para los roles sin base', () => {
  const alerta = { rol: 'lider', hora: '2026-12-16T05', veces: 5.2, tokens: 9 * MILLON, promedio: MILLON };
  const m = modelo(armar({ dias: { '2026-12-16': { lider: [1, 0, 0, 0] } }, alertas: [alerta], sinBase: ['fabrica_cerebro'] }), 'd7');
  assert.equal(m.columnas.find((c) => c.etiqueta === '16-12')?.alarma, true);
  assert.equal(m.columnas.find((c) => c.etiqueta === '17-12')?.alarma, false);
  assert.equal(m.filas.find((f) => f.rol === 'lider')?.alarma, true);
  assert.match(m.alerta ?? '', /Consumo anormal: Líder de Fábrica gastó 9,0 M en la hora de las 05:00 del 16-12, 5,2 veces su promedio por hora \(1,0 M\)\. Umbral: 5×\./);
  assert.match(m.leyendaAlerta, /Fábrica Cerebro: sin base suficiente para alertar/);
});

test('sin alertas: la franja no sale pero la leyenda lo dice (nunca en silencio) y las filas sin base lo dicen', () => {
  const m = modelo(armar({ dias: { '2026-12-17': { fabrica_cerebro: [1, 0, 0, 0], lider: [1, 0, 0, 0] } }, sinBase: ['fabrica_cerebro'] }), 'd7');
  assert.equal(m.alerta, null);
  assert.match(m.leyendaAlerta, /Sin alertas de consumo anormal/);
  assert.match(m.leyendaAlerta, /umbral 5×/);
  assert.match(m.leyendaAlerta, /sin base suficiente para alertar/);
  assert.equal(m.filas.find((f) => f.rol === 'fabrica_cerebro')?.sinBase, true);
  assert.equal(m.filas.find((f) => f.rol === 'lider')?.sinBase, false);
});

test('una alerta fuera del rango no se muestra en la franja (rango «Hoy»)', () => {
  const p = armar({ alertas: [{ rol: 'lider', hora: '2026-12-16T05', veces: 6, tokens: 6, promedio: 1 }] });
  assert.equal(modelo(p, 'hoy').alerta, null);
  assert.notEqual(modelo(p, 'd7').alerta, null);
});

test('hora desconocida (-1): el rango «Hoy» no marca ninguna hora y la cifra «esta hora» dice «sin dato»', () => {
  const m = modeloRol(BASE, { hoy: HOY, hora: -1, rango: 'hoy', modo: 'todo' });
  assert.equal(m.columnas.filter((c) => c.hoy).length, 0);
  assert.equal(m.cifraRango.valor, null);
});

test('rango o modo desconocido: error explícito, nunca un valor por omisión', () => {
  assert.throws(() => modelo(BASE, 'siempre'), /rango/);
  assert.throws(() => modelo(BASE, 'd7', 'mitad'), /modo/);
});

test('el fixture completo da un modelo sin la palabra «sesion» en ningún texto que salga de por_rol', () => {
  const p = leerPorRol(JSON.parse(readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8')).tokens.por_rol);
  for (const r of RANGOS) for (const modo of MODOS) {
    const m = modeloRol(p, { hoy: HOY, hora: 23, rango: r.id, modo });
    assert.equal(/sesion/i.test(JSON.stringify(m)), false, `${r.id}/${modo}`);
  }
});

test('formatoPorcentaje: coma decimal, hasta 2 decimales en lo pequeño, «< 0,01 %» y 0 % sin total', async () => {
  const { formatoPorcentaje } = await import('../../sitio/app/tokens-formato.mjs');
  assert.equal(formatoPorcentaje(969, 1000), '96,9 %');
  assert.equal(formatoPorcentaje(62, 10000), '0,62 %');
  assert.equal(formatoPorcentaje(1, 100000), '< 0,01 %');
  assert.equal(formatoPorcentaje(0, 100), '0 %');
  assert.equal(formatoPorcentaje(5, 0), '0 %');
  assert.equal(formatoPorcentaje(100, 100), '100 %');
  assert.equal(formatoPorcentaje(1, 10), '10 %');
});

test('día cerrado con roles vacíos: sale `sin` (rayado, «sin datos completos»), nunca 0, tenga o no completo_desde; hoy vacío no se raya', () => {
  const dias = { '2026-12-17': {}, '2026-12-16': { lider: [5, 0, 0, 0] }, '2026-12-14': { lider: [7, 0, 0, 0] } };
  for (const completo of ['2026-12-12', '2026-12-01']) {
    const m = modelo(armar({ completo, dias }), 'd7');
    const col = (/** @type {string} */ e) => m.columnas.find((c) => c.etiqueta === e);
    assert.equal(col('15-12')?.sin, true, `15-12 es un hueco cerrado (completo_desde ${completo})`);
    assert.equal(col('15-12')?.total, null);
    assert.equal(col('15-12')?.segmentos.length, 0);
    assert.match(col('15-12')?.desglose[0].texto ?? '', /sin datos completos/);
    assert.equal(col('16-12')?.sin, false, 'un día cerrado con consumo cuenta');
    assert.equal(col('17-12')?.sin, false, 'hoy sin consumo todavía no se raya');
    assert.equal(col('17-12')?.total, 0);
  }
  assert.equal(modelo(armar({ completo: '2026-12-01', dias }), 'd7').cifraRango.valor, 5 + 7, 'el hueco no suma ni inventa ceros');
});

test('desglose en «Sin lectura de caché»: la caché leída no se lista y los % de los otros tipos son sobre el total sin caché', () => {
  const dia = (/** @type {string} */ modo) => modelo(BASE, 'd7', modo).columnas.find((c) => c.etiqueta === '16-12')?.desglose.map((l) => l.texto) ?? [];
  const todo = dia('todo');
  assert.ok(todo.some((t) => t.startsWith('Lectura de caché:')), 'con todo sí se lista');
  const sin = dia('sin');
  assert.equal(sin.some((t) => /Lectura de caché/.test(t)), false, 'sin caché no se lista');
  assert.ok(sin.some((t) => /^Salida.* · 50 %$/.test(t)), `salida es la mitad del total sin caché: ${sin.join(' | ')}`);
  assert.ok(sin.some((t) => /^Escritura de caché.*50 %$/.test(t)));
  assert.match(sin[0], /sin lectura de caché/);
});
