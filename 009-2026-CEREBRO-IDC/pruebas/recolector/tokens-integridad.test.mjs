// Integridad de las historias: no se escribe nada con la pasada incompleta (presupuesto de bytes agotado o atraso tras un corte por memoria),
// y los eventos de consumo anormal no nombran a Inversiones. Fuentes inventadas.
import test from 'node:test';
import { SIN_RSS } from './apoyo/sin-rss.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { crearContadorTokens } from '../../recolector/tokens.mjs';
import { eventosDeAlertas } from '../../recolector/monitor-alertas.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { instante, linea, montar } from './apoyo/transcripciones-tokens.mjs';

const CTX = { roles: new Map([['conv-l', 'lider']]), estado: { sesiones: {}, nombres: {} } };
const resp = (dia, hora, id, total) => linea({ ms: instante(dia, hora, 5), id, req: `r-${id}`, sesion: 'conv-l', uso: [total, 0, 0, 0] });
const relleno = (n) => Array.from({ length: n }, (_, i) => JSON.stringify({ type: 'user', sessionId: 'conv-l', uuid: `rel-${i}`, message: { role: 'user', content: 'x'.repeat(200) } }));

function preparar(raiz, ahora) {
  fs.mkdirSync(path.join(raiz, 'proyectos'));
  montar(path.join(raiz, 'proyectos'), [{ conv: 'conv-l', lineas: [resp(11, 9, 'a', 7)] }], ahora);
  const rutas = { historia: path.join(raiz, 'dia.jsonl'), historiaHora: path.join(raiz, 'hora.jsonl') };
  fs.writeFileSync(rutas.historia, `${JSON.stringify({ fecha: '2026-12-10', roles: { lider: [1, 0, 0, 0] }, origen: 'reconstruido' })}\n`, { mode: 0o600 });
  fs.writeFileSync(rutas.historiaHora, `${JSON.stringify({ hora: '2026-12-10T09', roles: { lider: 1 } })}\n`, { mode: 0o600 });
  return rutas;
}
const crecer = (raiz, lineas) => fs.appendFileSync(path.join(raiz, 'proyectos', 'proyecto-inventado-uno', 'conv-l.jsonl'), `${lineas.join('\n')}\n`);

test('A1: con el presupuesto de bytes del seguimiento agotado la cifra es parcial (sin_leer ≥ 1) y NO se escribe historia de día ni de hora; al ponerse al día, sí', async () => {
  await conTemporal(async (raiz) => {
    const reloj = { ahora: instante(12, 0, 30) };
    const rutas = preparar(raiz, reloj.ahora);
    const [dias0, horas0] = [fs.readFileSync(rutas.historia, 'utf8'), fs.readFileSync(rutas.historiaHora, 'utf8')];
    const contador = crearContadorTokens({ rss: SIN_RSS, proyectos: path.join(raiz, 'proyectos'), reloj: () => reloj.ahora, ...rutas, presupuestoSeguimiento: 2048 });
    await contador.esperarPrimeraPasada();
    crecer(raiz, [...relleno(40), resp(11, 20, 'tarde', 9000)]); // mucho más que el presupuesto de la lectura
    const t = await contador.leer(reloj.ahora, CTX);
    assert.equal(t.sin_leer >= 1, true, 'la página dice «cifra parcial»');
    assert.equal(fs.readFileSync(rutas.historia, 'utf8'), dias0, 'la historia de días no se toca con atraso por leer');
    assert.equal(fs.readFileSync(rutas.historiaHora, 'utf8'), horas0, 'ni la de horas');
    let ultimo = t;
    for (let i = 0; i < 40 && ultimo.sin_leer > 0; i += 1) ultimo = await contador.leer(reloj.ahora, CTX);
    contador.detener();
    assert.equal(ultimo.sin_leer, 0);
    const filas = fs.readFileSync(rutas.historia, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
    assert.deepEqual(filas.at(-1).roles, { lider: [9007, 0, 0, 0] }, 'el día se escribe ya completo, con lo que llegó después');
  });
});

test('A1: tras una pasada cortada por memoria que dejó atraso, el atraso grande no se da por leído al minuto siguiente', async () => {
  await conTemporal(async (raiz) => {
    const reloj = { ahora: instante(12, 0, 30) };
    const rutas = preparar(raiz, reloj.ahora);
    const dias0 = fs.readFileSync(rutas.historia, 'utf8');
    const memoria = { alta: true };
    const contador = crearContadorTokens({ rss: SIN_RSS, proyectos: path.join(raiz, 'proyectos'), reloj: () => reloj.ahora, ...rutas, presupuestoSeguimiento: 2048, rss: () => (memoria.alta ? 2 ** 40 : 0) });
    await contador.esperarPrimeraPasada();
    memoria.alta = false;
    crecer(raiz, [...relleno(40), resp(11, 20, 'tarde', 9000)]);
    const t = await contador.leer(reloj.ahora, CTX);
    contador.detener();
    assert.equal(t.sin_leer >= 1, true);
    assert.equal(fs.readFileSync(rutas.historia, 'utf8'), dias0);
  });
});

test('M1: la alerta de un rol de Inversiones no produce evento (sigue en por_rol.alertas); la de los demás roles sí', () => {
  const alerta = (rol) => ({ rol, hora: '2026-12-17T20', veces: 6, tokens: 600, promedio: 100 });
  const t = { por_rol: { alertas: [alerta('fabrica_inv'), alerta('desarrollo_inv'), alerta('lider')] } };
  const eventos = eventosDeAlertas(t, [], instante(17, 23, 59));
  assert.deepEqual(eventos.map((e) => e.de), ['Líder de Fábrica']);
  assert.equal(JSON.stringify(eventos).includes('Inv'), false);
  assert.deepEqual(eventosDeAlertas({ por_rol: { alertas: [alerta('fabrica_inv')] } }, [], instante(17, 23, 59)), []);
});
