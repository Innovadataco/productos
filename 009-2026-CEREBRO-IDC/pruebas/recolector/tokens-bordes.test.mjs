// Bordes que antes no tenían prueba: lo posterior a la hora en curso, el día de completo_desde, el rol que redondea a 0 en «ahora» y la poda una sola vez al día. Datos inventados.
import test from 'node:test';
import { SIN_RSS } from './apoyo/sin-rss.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { crearContadorTokens } from '../../recolector/tokens.mjs';
import { generada } from '../../recolector/tiempo.mjs';
import { eventosDeAlertas } from '../../recolector/monitor-alertas.mjs';
import { validarMonitor } from '../../sitio/esquema/validar-monitor.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { instante, linea, montar } from './apoyo/transcripciones-tokens.mjs';

const MONITOR = JSON.parse(fs.readFileSync(new URL('../esquema/fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8'));
const CTX = { roles: new Map([['conv-l', 'lider']]), estado: { sesiones: {}, nombres: {} } };
const resp = (dia, hora, minuto, id, total) => linea({ ms: instante(dia, hora, minuto), id, req: `r-${id}`, sesion: 'conv-l', uso: [total, 0, 0, 0] });
const montarLineas = (raiz, lineas, mtime) => { fs.mkdirSync(path.join(raiz, 'proyectos')); montar(path.join(raiz, 'proyectos'), [{ conv: 'conv-l', lineas }], mtime); };
async function leer(raiz, ahora, extra = {}) {
  const contador = crearContadorTokens({ rss: SIN_RSS, proyectos: path.join(raiz, 'proyectos'), reloj: () => ahora, ...extra });
  await contador.esperarPrimeraPasada();
  const t = await contador.leer(ahora, CTX);
  contador.detener();
  return t;
}
const validar = (t, ahora) => validarMonitor(JSON.stringify({ ...MONITOR, generado: generada(ahora), tokens: t, eventos: eventosDeAlertas(t, [], ahora) }));

test('una respuesta con sello de una hora posterior a la corrida no entra en por_hora ni en dias (cuadran con hoy y el monitor valida)', async () => {
  await conTemporal(async (raiz) => {
    const ahora = instante(17, 10, 58);
    montarLineas(raiz, [resp(17, 9, 0, 'a', 7), resp(17, 11, 2, 'futura', 500)], ahora);
    const t = await leer(raiz, ahora);
    assert.deepEqual(t.por_rol.hoy_por_hora[11], {}, 'la hora 11 aún no llega');
    const sumaPorHora = t.por_rol.hoy_por_hora.reduce((s, h) => s + (h.lider?.[0] ?? 0), 0);
    assert.equal(t.por_rol.dias[59].roles.lider[0], sumaPorHora, 'dias[59] y la suma por hora son lo mismo');
    assert.equal(validar(t, ahora).ok, true);
  });
});

test('el día de completo_desde sale del agregado como los demás del mes (no queda vacío)', async () => {
  await conTemporal(async (raiz) => {
    const ahora = instante(12, 10, 0);
    montarLineas(raiz, [resp(10, 9, 0, 'a', 7), resp(12, 9, 0, 'b', 3)], ahora);
    const historia = path.join(raiz, 'dia.jsonl');
    fs.writeFileSync(historia, `${JSON.stringify({ fecha: '2026-12-10', roles: {}, origen: 'reconstruido' })}\n`, { mode: 0o600 });
    const t = await leer(raiz, ahora, { historia });
    assert.equal(t.por_rol.completo_desde, '2026-12-10');
    const dias = Object.fromEntries(t.por_rol.dias.map((d) => [d.fecha, d.roles]));
    assert.deepEqual(dias['2026-12-10'], { lider: [7, 0, 0, 0] });
    assert.deepEqual(dias['2026-12-09'], {}, 'antes de completo_desde: vacío');
  });
});

test('«ahora» por rol: un rol cuyo promedio por minuto redondea a 0 no va (nunca un rol en 0)', async () => {
  await conTemporal(async (raiz) => {
    const ahora = instante(17, 10, 2);
    montarLineas(raiz, [resp(17, 10, 0, 'a', 1)], ahora);
    const t = await leer(raiz, ahora);
    assert.deepEqual(t.por_rol.ahora, {});
    assert.equal(validar(t, ahora).ok, true);
  });
});

test('la poda de la historia por hora corre una sola vez al día: una segunda lectura del mismo día no vuelve a podar', async () => {
  await conTemporal(async (raiz) => {
    const ahora = instante(17, 10, 30);
    montarLineas(raiz, [resp(17, 9, 0, 'a', 7)], ahora);
    const historiaHora = path.join(raiz, 'hora.jsonl');
    fs.writeFileSync(historiaHora, `${JSON.stringify({ hora: '2026-12-16T05', roles: { lider: 1 } })}\n`, { mode: 0o600 });
    const contador = crearContadorTokens({ rss: SIN_RSS, proyectos: path.join(raiz, 'proyectos'), reloj: () => ahora, historiaHora });
    await contador.esperarPrimeraPasada();
    await contador.leer(ahora, CTX);
    fs.appendFileSync(historiaHora, `${JSON.stringify({ hora: '2026-11-01T05', roles: { lider: 1 } })}\n`);
    await contador.leer(ahora, CTX);
    contador.detener();
    assert.equal(fs.readFileSync(historiaHora, 'utf8').includes('2026-11-01T05'), true, 'la segunda lectura del día no poda');
  });
});
