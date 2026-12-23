// Sin huecos callados en las historias por día y por hora: el residente que estuvo caído (a la medianoche o en el cambio de mes) completa lo que falta
// leyendo las transcripciones, con origen «recuperado», solo con la pasada completa, sin repetir y sin inventar ceros. Fuentes inventadas.
import test from 'node:test';
import { SIN_RSS } from './apoyo/sin-rss.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { crearContadorTokens } from '../../recolector/tokens.mjs';
import { recuperarHuecos } from '../../recolector/recuperar-huecos.mjs';
import { leerHistoria } from '../../recolector/historia-tokens.mjs';
import { leerHoras } from '../../recolector/historia-hora.mjs';
import { generada } from '../../recolector/tiempo.mjs';
import { eventosDeAlertas } from '../../recolector/monitor-alertas.mjs';
import { validarMonitor } from '../../sitio/esquema/validar-monitor.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { instante, linea, montar } from './apoyo/transcripciones-tokens.mjs';

const MONITOR = JSON.parse(fs.readFileSync(new URL('../esquema/fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8'));
const CTX = { roles: new Map([['conv-l', 'lider']]), estado: { sesiones: {}, nombres: {} } };
const resp = (dia, hora, id, total, mes = 12) => linea({ ms: instante(dia, hora, 5, mes), id, req: `r-${id}`, sesion: 'conv-l', uso: [total, 0, 0, 0] });
const filaDia = (fecha, total = 1, origen = 'reconstruido') => `${JSON.stringify({ fecha, roles: { lider: [total, 0, 0, 0] }, origen })}\n`;
const filaHora = (hora, total = 1) => `${JSON.stringify({ hora, roles: { lider: total } })}\n`;

/** Prepara `<raiz>/proyectos` con las líneas, la historia por día y la de hora (texto o `null`: sin archivo). */
function preparar(raiz, { lineas, dias = null, horas = null, mtime }) {
  fs.mkdirSync(path.join(raiz, 'proyectos'));
  montar(path.join(raiz, 'proyectos'), [{ conv: 'conv-l', lineas }], mtime);
  const rutas = { historia: path.join(raiz, 'dia.jsonl'), historiaHora: path.join(raiz, 'hora.jsonl') };
  if (dias !== null) fs.writeFileSync(rutas.historia, dias, { mode: 0o600 });
  if (horas !== null) fs.writeFileSync(rutas.historiaHora, horas, { mode: 0o600 });
  return rutas;
}
async function pasar(raiz, rutas, reloj, extra = {}) {
  const avisos = [];
  const contador = crearContadorTokens({ rss: SIN_RSS, proyectos: path.join(raiz, 'proyectos'), reloj: () => reloj.ahora, registrar: (l) => avisos.push(l), ...rutas, ...extra });
  await contador.esperarPrimeraPasada();
  const t = await contador.leer(reloj.ahora, CTX);
  contador.detener();
  return { t, avisos };
}
const lineasDe = (ruta) => fs.readFileSync(ruta, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const validar = (t, ahora) => validarMonitor(JSON.stringify({ ...MONITOR, generado: generada(ahora), tokens: t, eventos: eventosDeAlertas(t, [], ahora) }));

test('(a) residente caído a medianoche: al arrancar recupera el día cerrado que faltaba, «recuperado», y la historia solo crece', async () => {
  await conTemporal(async (raiz) => {
    const reloj = { ahora: instante(12, 0, 30) };
    const previo = filaDia('2026-12-09') + filaDia('2026-12-10');
    const rutas = preparar(raiz, { lineas: [resp(11, 9, 'a', 7), resp(11, 23, 'b', 3)], dias: previo, mtime: reloj.ahora });
    await pasar(raiz, rutas, reloj);
    const texto = fs.readFileSync(rutas.historia, 'utf8');
    assert.equal(texto.startsWith(previo), true, 'lo que ya estaba queda igual, byte a byte');
    assert.deepEqual(lineasDe(rutas.historia).slice(2), [{ fecha: '2026-12-11', roles: { lider: [10, 0, 0, 0] }, origen: 'recuperado' }]);
    assert.equal(fs.statSync(rutas.historia).mode & 0o777, 0o600);
  });
});

test('(b) residente caído en el cambio de mes: recupera el último día y la última hora del mes anterior leyendo ese mes, antes que lo del mes en curso', async () => {
  await conTemporal(async (raiz) => {
    const reloj = { ahora: instante(2, 10, 30) };
    const rutas = preparar(raiz, {
      lineas: [resp(29, 9, 'n29', 5, 11), resp(30, 23, 'n30', 8, 11), resp(1, 8, 'd01', 4), resp(2, 9, 'd02', 2)],
      dias: filaDia('2026-11-20') + filaDia('2026-11-28'), horas: filaHora('2026-11-28T10'), mtime: reloj.ahora,
    });
    await pasar(raiz, rutas, reloj);
    const filas = lineasDe(rutas.historia);
    assert.deepEqual(filas.slice(2).map((f) => [f.fecha, f.origen]), [['2026-11-29', 'recuperado'], ['2026-11-30', 'recuperado'], ['2026-12-01', 'recuperado']], 'en orden: noviembre antes que diciembre');
    assert.deepEqual(filas[3].roles, { lider: [8, 0, 0, 0] });
    const horas = (await leerHoras(rutas.historiaHora)).valor;
    assert.deepEqual([...horas.keys()], ['2026-11-28T10', '2026-11-29T09', '2026-11-30T23', '2026-12-01T08', '2026-12-02T09'], 'en orden: las del mes anterior antes que las del mes en curso');
    assert.deepEqual(horas.get('2026-11-30T23'), { lider: 8 });
    const { t } = await pasar(raiz, rutas, reloj); // la corrida siguiente ya lee la historia recuperada
    const dias = Object.fromEntries(t.por_rol.dias.map((d) => [d.fecha, d.roles]));
    assert.deepEqual(dias['2026-11-30'], { lider: [8, 0, 0, 0] }, 'la historia recuperada alimenta `dias`');
    assert.equal(validar(t, reloj.ahora).ok, true);
  });
});

test('(c) hueco de horas dentro del día: la hora que faltaba se completa y las que había no se tocan', async () => {
  await conTemporal(async (raiz) => {
    const reloj = { ahora: instante(2, 10, 30) };
    const previas = filaHora('2026-12-02T05', 9) + filaHora('2026-12-02T07', 9);
    const rutas = preparar(raiz, { lineas: [resp(2, 5, 'x', 9), resp(2, 6, 'y', 6), resp(2, 7, 'z', 9)], dias: filaDia('2026-12-01'), horas: previas, mtime: reloj.ahora });
    await pasar(raiz, rutas, reloj);
    assert.equal(fs.readFileSync(rutas.historiaHora, 'utf8').startsWith(previas), true);
    const horas = (await leerHoras(rutas.historiaHora)).valor;
    assert.deepEqual(horas.get('2026-12-02T06'), { lider: 6 });
    assert.equal(horas.size, 3);
  });
});

test('(d) las transcripciones ya no tienen esas fechas: no se escribe nada (ni ceros), `dias` las trae con roles vacíos y todo sigue coherente', async () => {
  await conTemporal(async (raiz) => {
    const reloj = { ahora: instante(2, 10, 30) };
    const previo = filaDia('2026-11-20') + filaDia('2026-11-25');
    const rutas = preparar(raiz, { lineas: [resp(2, 9, 'solo-hoy', 3)], dias: previo, horas: filaHora('2026-11-25T10'), mtime: reloj.ahora });
    const { t } = await pasar(raiz, rutas, reloj);
    assert.equal(fs.readFileSync(rutas.historia, 'utf8'), previo, 'ni una línea nueva');
    assert.deepEqual((await leerHoras(rutas.historiaHora)).valor.size, 2, 'solo la hora de hoy, del mes en curso: ninguna de noviembre');
    assert.equal(fs.readFileSync(rutas.historiaHora, 'utf8').startsWith(filaHora('2026-11-25T10')), true);
    const dias = Object.fromEntries(t.por_rol.dias.map((d) => [d.fecha, d.roles]));
    for (const fecha of ['2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01']) assert.deepEqual(dias[fecha], {}, fecha);
    assert.deepEqual(t.por_rol.alertas, []);
    assert.equal(validar(t, reloj.ahora).ok, true);
  });
});

test('(e) pasada incompleta: con archivos sin leer o con corte por memoria no recupera ni escribe, y recuperarHuecos devuelve null', async () => {
  await conTemporal(async (raiz) => {
    const reloj = { ahora: instante(2, 10, 30) };
    const previo = filaDia('2026-11-20') + filaDia('2026-11-28');
    const rutas = preparar(raiz, { lineas: [resp(29, 9, 'n29', 5, 11), resp(2, 9, 'd02', 2)], dias: previo, horas: filaHora('2026-11-28T10'), mtime: reloj.ahora });
    const ilegible = path.join(raiz, 'proyectos', 'proyecto-inventado-uno', 'conv-l.jsonl');
    fs.chmodSync(ilegible, 0o000);
    try {
      const { t } = await pasar(raiz, rutas, reloj);
      assert.equal(t.sin_leer > 0, true);
    } finally { fs.chmodSync(ilegible, 0o600); }
    assert.equal(fs.readFileSync(rutas.historia, 'utf8'), previo);
    assert.equal(fs.readFileSync(rutas.historiaHora, 'utf8'), filaHora('2026-11-28T10'));
    // corte por memoria en la pasada
    await pasar(raiz, rutas, reloj, { rss: () => 2 ** 40 });
    assert.equal(fs.readFileSync(rutas.historia, 'utf8'), previo);
    // la recuperación sola, con la memoria pasada del tope: todo o nada
    const historiaDias = (await leerHistoria(rutas.historia)).valor;
    const historiaHora = (await leerHoras(rutas.historiaHora)).valor;
    const cortada = await recuperarHuecos({ rss: SIN_RSS, proyectos: path.join(raiz, 'proyectos'), ahoraMs: reloj.ahora, contexto: CTX, historiaDias, historiaHora, rss: () => 2 ** 40 });
    assert.equal(cortada, null);
    const entera = await recuperarHuecos({ rss: SIN_RSS, proyectos: path.join(raiz, 'proyectos'), ahoraMs: reloj.ahora, contexto: CTX, historiaDias, historiaHora });
    assert.deepEqual(entera.dias.map((f) => f.fecha), ['2026-11-29']);
  });
});

test('(f) es idempotente: otra pasada (un contador nuevo) no agrega ninguna línea, ni de días ni de horas', async () => {
  await conTemporal(async (raiz) => {
    const reloj = { ahora: instante(2, 10, 30) };
    const rutas = preparar(raiz, { lineas: [resp(29, 9, 'n29', 5, 11), resp(30, 23, 'n30', 8, 11), resp(1, 8, 'd01', 4)], dias: filaDia('2026-11-20') + filaDia('2026-11-28'), horas: filaHora('2026-11-28T10'), mtime: reloj.ahora });
    await pasar(raiz, rutas, reloj);
    const [dias, horas] = [fs.readFileSync(rutas.historia, 'utf8'), fs.readFileSync(rutas.historiaHora, 'utf8')];
    await pasar(raiz, rutas, reloj);
    assert.equal(fs.readFileSync(rutas.historia, 'utf8'), dias);
    assert.equal(fs.readFileSync(rutas.historiaHora, 'utf8'), horas);
  });
});

test('un residente que estuvo vivo durante el día lo cierra con origen «recolector»; el que lo completa después, «recuperado»', async () => {
  await conTemporal(async (raiz) => {
    const reloj = { ahora: instante(11, 23, 59) };
    const rutas = preparar(raiz, { lineas: [resp(11, 9, 'a', 7)], dias: filaDia('2026-12-09') + filaDia('2026-12-10'), mtime: reloj.ahora });
    const contador = crearContadorTokens({ rss: SIN_RSS, proyectos: path.join(raiz, 'proyectos'), reloj: () => reloj.ahora, historia: rutas.historia });
    await contador.esperarPrimeraPasada();
    await contador.leer(reloj.ahora, CTX);
    assert.equal(lineasDe(rutas.historia).length, 2, 'el día 11 aún no cerró');
    reloj.ahora = instante(12, 0, 1);
    await contador.leer(reloj.ahora, CTX);
    contador.detener();
    assert.deepEqual(lineasDe(rutas.historia).at(-1), { fecha: '2026-12-11', roles: { lider: [7, 0, 0, 0] }, origen: 'recolector' });
  });
});
