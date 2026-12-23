// Alertas de consumo anormal de punta a punta: el contador (historia por hora + agregado del mes), el evento CONSUMO_ANORMAL y el validador. Datos inventados.
import test from 'node:test';
import { SIN_RSS } from './apoyo/sin-rss.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { crearContadorTokens } from '../../recolector/tokens.mjs';
import { eventosDeAlertas } from '../../recolector/monitor-alertas.mjs';
import { leerHoras, agregarHoras } from '../../recolector/historia-hora.mjs';
import { generada } from '../../recolector/tiempo.mjs';
import { validarMonitor } from '../../sitio/esquema/validar-monitor.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { instante, linea, montar } from './apoyo/transcripciones-tokens.mjs';

const MONITOR = JSON.parse(fs.readFileSync(new URL('../esquema/fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8'));
const CTX = { roles: new Map([['conv-l', 'lider'], ['conv-d', 'desarrollo_pi']]), estado: { sesiones: {}, nombres: {} } };
const AHORA = instante(17, 23, 59);
const resp = (dia, hora, id, total, sesion = 'conv-l', mes = 12, anio = 2026) => linea({ ms: instante(dia, hora, 5, mes, anio), id, req: `r-${id}`, sesion, uso: [total, 0, 0, 0] });
/** Seis horas de base de 100 (10 a 15 h del día 17) y la de las 23 h con `pico`. */
const horas = (pico, sesion = 'conv-l') => [10, 11, 12, 13, 14, 15].map((h) => resp(17, h, `b${h}${sesion}`, 100, sesion)).concat(resp(17, 23, `p${sesion}`, pico, sesion));

async function leerCon(raiz, { lineas, extra = {}, ahora = AHORA, mtime = AHORA, hora = true }) {
  const proyectos = path.join(raiz, 'proyectos');
  fs.mkdirSync(proyectos, { recursive: true });
  montar(proyectos, [{ conv: 'conv-l', lineas }], mtime);
  const contador = crearContadorTokens({ rss: SIN_RSS, proyectos, reloj: () => ahora, historiaHora: hora ? path.join(raiz, 'hora.jsonl') : null, ...extra });
  await contador.esperarPrimeraPasada();
  const t = await contador.leer(ahora, CTX);
  contador.detener();
  return t;
}
const validar = (t, ahora = AHORA) => validarMonitor(JSON.stringify({ ...MONITOR, generado: generada(ahora), tokens: t, eventos: eventosDeAlertas(t, [], ahora) }));

test('dispara con N = 5 en el límite (5×), no con 4,9× y no con --alerta-veces mayor; el monitor sigue siendo válido', async () => {
  await conTemporal(async (raiz) => {
    const t = await leerCon(raiz, { lineas: horas(500) });
    assert.deepEqual(t.por_rol.alertas, [{ rol: 'lider', hora: '2026-12-17T23', veces: 5, tokens: 500, promedio: 100 }]);
    assert.deepEqual(t.por_rol.sin_base, []);
    const v = validar(t);
    assert.equal(v.ok, true, v.codigo);
  });
  await conTemporal(async (raiz) => assert.deepEqual((await leerCon(raiz, { lineas: horas(490) })).por_rol.alertas, []));
  await conTemporal(async (raiz) => assert.deepEqual((await leerCon(raiz, { lineas: horas(500), extra: { umbral: 6 } })).por_rol.alertas, []));
});

test('menos de 6 horas de base: no hay alerta y el rol va en sin_base (el validador lo acepta)', async () => {
  await conTemporal(async (raiz) => {
    const t = await leerCon(raiz, { lineas: horas(5000).slice(2) });
    assert.deepEqual(t.por_rol.alertas, []);
    assert.deepEqual(t.por_rol.sin_base, ['lider']);
    assert.equal(validar(t).ok, true);
  });
});

test('sin --historia-hora no hay alertas y todo rol con consumo va en sin_base', async () => {
  await conTemporal(async (raiz) => {
    const t = await leerCon(raiz, { lineas: horas(5000), hora: false });
    assert.deepEqual(t.por_rol.alertas, []);
    assert.deepEqual(t.por_rol.sin_base, ['lider']);
    assert.equal(validar(t).ok, true);
  });
});

test('la base cruza el cambio de mes: las horas de diciembre de la historia por hora cuentan para una alerta de enero', async () => {
  await conTemporal(async (raiz) => {
    const enero = instante(2, 10, 30, 1, 2027);
    await agregarHoras(path.join(raiz, 'hora.jsonl'), [20, 21, 22, 23].map((h) => ({ hora: `2026-12-31T${h}`, roles: { lider: 100 } })).concat([{ hora: '2026-12-30T05', roles: { lider: 100 } }, { hora: '2026-12-30T06', roles: { lider: 100 } }]));
    const t = await leerCon(raiz, { lineas: [resp(2, 10, 'ene', 800, 'conv-l', 1, 2027)], ahora: enero, mtime: enero });
    assert.deepEqual(t.por_rol.alertas, [{ rol: 'lider', hora: '2027-01-02T10', veces: 8, tokens: 800, promedio: 100 }]);
    assert.equal(validar(t, enero).ok, true);
  });
});

test('las horas cerradas se agregan a la historia por hora (modo 600, una vez cada una, sin la hora en curso) solo con la pasada completa', async () => {
  await conTemporal(async (raiz) => {
    await leerCon(raiz, { lineas: horas(500) });
    const ruta = path.join(raiz, 'hora.jsonl');
    const h = (await leerHoras(ruta)).valor;
    assert.deepEqual([...h.keys()], ['2026-12-17T10', '2026-12-17T11', '2026-12-17T12', '2026-12-17T13', '2026-12-17T14', '2026-12-17T15', '2026-12-17T23'].slice(0, 6));
    assert.deepEqual(h.get('2026-12-17T10'), { lider: 100 });
    assert.equal(fs.statSync(ruta).mode & 0o777, 0o600);
    const antes = fs.readFileSync(ruta, 'utf8');
    await leerCon(path.join(raiz), { lineas: horas(500) }).catch(() => {});
    assert.equal(fs.readFileSync(ruta, 'utf8'), antes, 'otra lectura no duplica');
  });
});

test('con archivos sin leer no se agrega nada a la historia por hora', async () => {
  await conTemporal(async (raiz) => {
    const proyectos = path.join(raiz, 'proyectos');
    fs.mkdirSync(proyectos);
    montar(proyectos, [{ conv: 'conv-l', lineas: horas(500) }], AHORA);
    const ilegible = path.join(proyectos, 'proyecto-inventado-uno', 'conv-l.jsonl');
    fs.chmodSync(ilegible, 0o000);
    try {
      const contador = crearContadorTokens({ rss: SIN_RSS, proyectos, reloj: () => AHORA, historiaHora: path.join(raiz, 'hora.jsonl') });
      await contador.esperarPrimeraPasada();
      const t = await contador.leer(AHORA, CTX);
      contador.detener();
      assert.equal(t.sin_leer > 0, true);
    } finally { fs.chmodSync(ilegible, 0o600); }
    assert.equal(fs.existsSync(path.join(raiz, 'hora.jsonl')), false);
  });
});

test('una vez al día se poda la historia por hora a 15 días por reemplazo atómico', async () => {
  await conTemporal(async (raiz) => {
    const ruta = path.join(raiz, 'hora.jsonl');
    await agregarHoras(ruta, [{ hora: '2026-12-01T05', roles: { lider: 9 } }, { hora: '2026-12-02T22', roles: { lider: 9 } }, { hora: '2026-12-03T00', roles: { lider: 9 } }]);
    await leerCon(raiz, { lineas: horas(500) });
    const claves = [...(await leerHoras(ruta)).valor.keys()];
    assert.equal(claves.includes('2026-12-01T05'), false);
    assert.equal(claves.includes('2026-12-02T22'), false, 'más de 15 días antes de la hora en curso');
    assert.equal(claves.includes('2026-12-03T00'), true, 'dentro de los 15 días (con 8 se habría podado)');
    assert.deepEqual(fs.readdirSync(raiz).filter((n) => n.startsWith('.')), [], 'sin temporales');
  });
});

test('evento CONSUMO_ANORMAL: uno por alerta, id propio y estable, título con coma decimal, de = nombre visible, para null, solo las de 24 h', () => {
  const alertas = [
    { rol: 'lider', hora: '2026-12-17T23', veces: 5.2, tokens: 915002, promedio: 175962 },
    { rol: 'desarrollo_pi', hora: '2026-12-17T09', veces: 7, tokens: 700, promedio: 100 },
    { rol: 'otras', hora: '2026-12-10T09', veces: 6, tokens: 600, promedio: 100 },
  ];
  const t = { por_rol: { alertas } };
  const previos = [{ id: 'e001', hace_min: 3, proyecto: null, tipo: 'COMMIT', titulo: 'cambio inventado', de: null, para: null, origen: 'dato' }];
  const eventos = eventosDeAlertas(t, previos, AHORA);
  const nuevos = eventos.filter((e) => e.tipo === 'CONSUMO_ANORMAL');
  assert.equal(nuevos.length, 2, 'la de hace 7 días no es de las últimas 24 h');
  assert.deepEqual(nuevos[0], { id: nuevos[0].id, hace_min: 0, proyecto: null, tipo: 'CONSUMO_ANORMAL', titulo: 'Consumo anormal · 5,2× su promedio por hora', de: 'Líder de Fábrica', para: null, origen: 'dato' });
  assert.equal(nuevos[1].hace_min > 0 && nuevos[1].hace_min <= 1440, true, 'la hora ya cerró: sus minutos desde el fin de la hora');
  assert.equal(nuevos[1].de, 'Desarrollo PI');
  assert.deepEqual(eventosDeAlertas(t, previos, AHORA), eventos, 'determinista: mismo id y mismos eventos en la corrida siguiente');
  assert.equal(new Set(eventos.map((e) => e.id)).size, eventos.length);
  assert.equal(eventos.every((e, i, a) => i === 0 || a[i - 1].hace_min <= e.hace_min), true, 'del más reciente al más antiguo');
  assert.equal(nuevos.every((e) => e.id.length <= 12), true);
  assert.equal(eventosDeAlertas({ por_rol: { alertas: [] } }, previos, AHORA), previos, 'sin alertas no cambia nada');
  assert.equal(eventosDeAlertas(null, previos, AHORA), previos);
  const otras = eventosDeAlertas({ por_rol: { alertas: [{ rol: 'otras', hora: '2026-12-17T20', veces: 6, tokens: 600, promedio: 100 }] } }, [], AHORA);
  assert.equal(otras[0].de, 'Otras');
});

test('el límite de 300 eventos se respeta aunque haya muchas alertas', () => {
  const previos = Array.from({ length: 300 }, (_, i) => ({ id: `e${String(i).padStart(3, '0')}`, hace_min: 100 + i, proyecto: null, tipo: 'COMMIT', titulo: 'x', de: null, para: null, origen: 'dato' }));
  const alertas = Array.from({ length: 20 }, (_, i) => ({ rol: 'lider', hora: `2026-12-17T${String(i).padStart(2, '0')}`, veces: 5, tokens: 500, promedio: 100 }));
  const eventos = eventosDeAlertas({ por_rol: { alertas } }, previos, AHORA);
  assert.equal(eventos.length, 300);
});
