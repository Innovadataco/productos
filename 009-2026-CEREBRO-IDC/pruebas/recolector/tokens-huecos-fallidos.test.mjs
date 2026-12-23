// Una recuperación de huecos que falla no puede dejar el hueco oculto: no se cierra nada del mes en curso hasta lograrla. Y los bordes que protegen
// completo_desde, el último día del mes anterior y las ventanas de 7 días. Fuentes inventadas.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { crearContadorTokens } from '../../recolector/tokens.mjs';
import { leerHistoria } from '../../recolector/historia-tokens.mjs';
import { leerHoras } from '../../recolector/historia-hora.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { instante, linea, montar } from './apoyo/transcripciones-tokens.mjs';

const CTX = { roles: new Map([['conv-l', 'lider'], ['conv-d', 'lider']]), estado: { sesiones: {}, nombres: {} } };
const resp = (sesion, ms, id, total) => linea({ ms, id, req: `r-${id}`, sesion, uso: [total, 0, 0, 0] });
const fila = (fecha, total) => `${JSON.stringify({ fecha, roles: { lider: [total, 0, 0, 0] }, origen: 'reconstruido' })}\n`;
const hora = (h, total) => `${JSON.stringify({ hora: h, roles: { lider: total } })}\n`;
const MINUTO = 60 * 1000;
const leerTexto = (ruta) => fs.readFileSync(ruta, 'utf8');
const filasDe = (ruta) => leerTexto(ruta).split('\n').filter(Boolean).map((l) => JSON.parse(l));

test('M1: si la recuperación del mes anterior falla, NO se cierran días ni horas del mes en curso; se reintenta a los 10 minutos y entonces se escribe todo, en orden', async () => {
  await conTemporal(async (raiz) => {
    const enero = instante(2, 10, 30, 1, 2027);
    const proyectos = path.join(raiz, 'proyectos');
    fs.mkdirSync(proyectos);
    // diciembre en un archivo que el mes en curso no lee (modificado en diciembre) y enero en otro
    montar(proyectos, [{ conv: 'conv-d', lineas: [resp('conv-d', instante(20, 9, 5), 'd20', 5)] }], instante(20, 12, 0));
    montar(proyectos, [{ conv: 'conv-l', lineas: [resp('conv-l', instante(1, 8, 5, 1, 2027), 'e01', 4)] }], enero);
    const rutas = { historia: path.join(raiz, 'dia.jsonl'), historiaHora: path.join(raiz, 'hora.jsonl') };
    fs.writeFileSync(rutas.historia, fila('2026-12-10', 1) + fila('2026-12-17', 2), { mode: 0o600 });
    fs.writeFileSync(rutas.historiaHora, hora('2026-12-17T09', 2), { mode: 0o600 });
    const [dias0, horas0] = [leerTexto(rutas.historia), leerTexto(rutas.historiaHora)];
    const ilegible = path.join(proyectos, 'proyecto-inventado-uno', 'conv-d.jsonl');
    const reloj = { ahora: enero };
    const avisos = [];
    const contador = crearContadorTokens({ proyectos, reloj: () => reloj.ahora, registrar: (l) => avisos.push(l), ...rutas });
    fs.chmodSync(ilegible, 0o000);
    try {
      await contador.esperarPrimeraPasada();
      const t = await contador.leer(reloj.ahora, CTX);
      assert.equal(t.sin_leer, 0, 'la pasada del mes en curso está completa: lo que falla es la recuperación');
      assert.equal(leerTexto(rutas.historia), dias0, 'no se cerró el 1 de enero: el hueco de diciembre seguiría visible');
      assert.equal(leerTexto(rutas.historiaHora), horas0);
      assert.equal(avisos.includes('aviso: tokens no disponibles'), true);
      fs.chmodSync(ilegible, 0o600);
      reloj.ahora = enero + 5 * MINUTO;
      await contador.leer(reloj.ahora, CTX);
      assert.equal(leerTexto(rutas.historia), dias0, 'a los 5 minutos aún no reintenta');
      reloj.ahora = enero + 11 * MINUTO;
      await contador.leer(reloj.ahora, CTX);
    } finally {
      fs.chmodSync(ilegible, 0o600);
      contador.detener();
    }
    const dias = filasDe(rutas.historia);
    assert.deepEqual(dias.slice(2).map((f) => [f.fecha, f.origen]), [['2026-12-20', 'recuperado'], ['2027-01-01', 'recuperado']], 'diciembre antes que enero');
    const horas = (await leerHoras(rutas.historiaHora)).valor;
    assert.deepEqual([...horas.keys()], ['2026-12-20T09', '2027-01-01T08'], 'la de 2026-12-17 ya salio de los 15 dias y se poda');
  });
});

test('M1: un residente que no tiene hueco (la historia llega al fin del mes anterior) cierra los días del mes sin esperar ningún reintento', async () => {
  await conTemporal(async (raiz) => {
    const enero = instante(3, 10, 30, 1, 2027);
    const proyectos = path.join(raiz, 'proyectos');
    fs.mkdirSync(proyectos);
    montar(proyectos, [{ conv: 'conv-l', lineas: [resp('conv-l', instante(1, 8, 5, 1, 2027), 'e01', 4), resp('conv-l', instante(2, 8, 5, 1, 2027), 'e02', 6)] }], enero);
    const historia = path.join(raiz, 'dia.jsonl');
    fs.writeFileSync(historia, fila('2026-12-10', 1) + fila('2026-12-31', 2), { mode: 0o600 });
    const contador = crearContadorTokens({ proyectos, reloj: () => enero, historia });
    await contador.esperarPrimeraPasada();
    await contador.leer(enero, CTX);
    contador.detener();
    assert.deepEqual(filasDe(historia).slice(2).map((f) => f.fecha), ['2027-01-01', '2027-01-02']);
  });
});

test('M4: el residente nunca mueve completo_desde hacia atrás: un día del mes anterior a completo_desde no se agrega', async () => {
  await conTemporal(async (raiz) => {
    const ahora = instante(12, 10, 0);
    const proyectos = path.join(raiz, 'proyectos');
    fs.mkdirSync(proyectos);
    montar(proyectos, [{ conv: 'conv-l', lineas: [resp('conv-l', instante(5, 9, 0), 'a', 3), resp('conv-l', instante(11, 9, 0), 'b', 8)] }], ahora);
    const historia = path.join(raiz, 'dia.jsonl');
    fs.writeFileSync(historia, fila('2026-12-10', 1), { mode: 0o600 });
    const contador = crearContadorTokens({ proyectos, reloj: () => ahora, historia });
    await contador.esperarPrimeraPasada();
    await contador.leer(ahora, CTX);
    contador.detener();
    const h = (await leerHistoria(historia)).valor;
    assert.equal(h.completoDesde, '2026-12-10');
    assert.deepEqual([...h.dias.keys()], ['2026-12-10', '2026-12-11'], 'el día 5 es anterior a completo_desde: no se agrega');
  });
});

test('M4: con una pasada incompleta al cierre del mes no se escribe el último día del mes anterior con cifras parciales', async () => {
  await conTemporal(async (raiz) => {
    const proyectos = path.join(raiz, 'proyectos');
    fs.mkdirSync(proyectos);
    const fin = instante(30, 23, 50, 11);
    montar(proyectos, [{ conv: 'conv-l', lineas: [resp('conv-l', instante(30, 9, 0, 11), 'a', 7)] }], fin);
    const historia = path.join(raiz, 'dia.jsonl');
    fs.writeFileSync(historia, fila('2026-11-20', 1), { mode: 0o600 });
    const reloj = { ahora: fin };
    const contador = crearContadorTokens({ proyectos, reloj: () => reloj.ahora, historia, presupuestoSeguimiento: 2048 });
    await contador.esperarPrimeraPasada();
    const relleno = Array.from({ length: 40 }, (_, i) => JSON.stringify({ type: 'user', sessionId: 'conv-l', uuid: `rel-${i}`, message: { role: 'user', content: 'x'.repeat(200) } }));
    fs.appendFileSync(path.join(proyectos, 'proyecto-inventado-uno', 'conv-l.jsonl'), `${[...relleno, resp('conv-l', instante(30, 23, 40, 11), 'tarde', 900)].join('\n')}\n`);
    const parcial = await contador.leer(fin, CTX);
    assert.equal(parcial.sin_leer >= 1, true);
    reloj.ahora = instante(1, 0, 30);
    let t = await contador.leer(reloj.ahora, CTX);
    for (let i = 0; i < 60 && (t === null || t.calculando === true); i += 1) { await new Promise((r) => { setTimeout(r, 5); }); t = await contador.leer(reloj.ahora, CTX); }
    for (let i = 0; i < 5; i += 1) t = await contador.leer(reloj.ahora, CTX);
    contador.detener();
    const filas = filasDe(historia).filter((f) => f.fecha === '2026-11-30');
    assert.deepEqual(filas.map((f) => f.roles), [{ lider: [907, 0, 0, 0] }], 'el 30 se escribe completo (recuperado), nunca con la cifra parcial de 7');
  });
});

test('M4: la hora de hace 167 h (la más antigua de la ventana de 7 días) todavía se alerta', async () => {
  await conTemporal(async (raiz) => {
    const ahora = instante(17, 23, 59);
    const proyectos = path.join(raiz, 'proyectos');
    fs.mkdirSync(proyectos);
    const base = [10, 11, 12, 13, 14, 15].map((h) => resp('conv-l', instante(10, h, 5), `b${h}`, 100));
    montar(proyectos, [{ conv: 'conv-l', lineas: [...base, resp('conv-l', instante(11, 0, 5), 'pico', 5000)] }], ahora);
    const historiaHora = path.join(raiz, 'hora.jsonl');
    fs.writeFileSync(historiaHora, '', { mode: 0o600 });
    const contador = crearContadorTokens({ proyectos, reloj: () => ahora, historiaHora });
    await contador.esperarPrimeraPasada();
    const t = await contador.leer(ahora, CTX);
    contador.detener();
    assert.deepEqual(t.por_rol.alertas.map((a) => a.hora), ['2026-12-11T00']);
  });
});

test('M4: el borde de la ventana de alertas: una hora de hace 7 días justos (168 h) ya no se alerta, y «sin_base» mira los últimos 7 días, no 8', async () => {
  await conTemporal(async (raiz) => {
    const ahora = instante(17, 23, 59);
    const proyectos = path.join(raiz, 'proyectos');
    fs.mkdirSync(proyectos);
    const base = [10, 11, 12, 13, 14, 15].map((h) => resp('conv-l', instante(8, h, 5), `b${h}`, 100));
    montar(proyectos, [{ conv: 'conv-l', lineas: [...base, resp('conv-l', instante(10, 23, 5), 'pico', 5000)] }], ahora);
    const historiaHora = path.join(raiz, 'hora.jsonl');
    fs.writeFileSync(historiaHora, '', { mode: 0o600 });
    const contador = crearContadorTokens({ proyectos, reloj: () => ahora, historiaHora });
    await contador.esperarPrimeraPasada();
    const t = await contador.leer(ahora, CTX);
    contador.detener();
    assert.equal(t.por_rol.alertas.length, 0, 'el pico de las 23 h del día 10 es de hace 168 h: fuera de la ventana de 7 días');
  });
  await conTemporal(async (raiz) => {
    const ahora = instante(17, 23, 59);
    const proyectos = path.join(raiz, 'proyectos');
    fs.mkdirSync(proyectos);
    montar(proyectos, [{ conv: 'conv-l', lineas: [resp('conv-l', instante(10, 9, 0), 'viejo', 5)] }], ahora);
    const historia = path.join(raiz, 'dia.jsonl');
    fs.writeFileSync(historia, fila('2026-12-01', 1), { mode: 0o600 });
    const contador = crearContadorTokens({ proyectos, reloj: () => ahora, historia });
    await contador.esperarPrimeraPasada();
    const t = await contador.leer(ahora, CTX);
    contador.detener();
    assert.deepEqual(t.por_rol.sin_base, [], 'el consumo del día 10 es de hace 8 días: sin historia por hora no cuenta como de los últimos 7');
    assert.equal(t.por_rol.dias.find((d) => d.fecha === '2026-12-10').roles.lider[0], 5);
  });
});

/** Escenario de enero con diciembre en un archivo aparte (modificado en diciembre, que el mes en curso no lee) y la historia al 17-12. */
function escenarioEnero(raiz) {
  const proyectos = path.join(raiz, 'proyectos');
  fs.mkdirSync(proyectos);
  montar(proyectos, [{ conv: 'conv-d', lineas: [resp('conv-d', instante(20, 9, 5), 'd20', 5)] }], instante(20, 12, 0));
  montar(proyectos, [{ conv: 'conv-l', lineas: [resp('conv-l', instante(1, 8, 5, 1, 2027), 'e01', 4), resp('conv-l', instante(31, 8, 5, 1, 2027), 'e31', 6)] }], instante(31, 12, 0, 1, 2027));
  const rutas = { historia: path.join(raiz, 'dia.jsonl'), historiaHora: path.join(raiz, 'hora.jsonl') };
  fs.writeFileSync(rutas.historia, fila('2026-12-10', 1) + fila('2026-12-17', 2), { mode: 0o600 });
  fs.writeFileSync(rutas.historiaHora, hora('2026-12-17T09', 2), { mode: 0o600 });
  return { proyectos, rutas, ilegible: path.join(proyectos, 'proyecto-inventado-uno', 'conv-d.jsonl') };
}
const hasta = async (contador, ahora) => {
  let t = await contador.leer(ahora, CTX);
  for (let i = 0; i < 100 && (t === null || t.calculando === true); i += 1) { await new Promise((r) => { setTimeout(r, 5); }); t = await contador.leer(ahora, CTX); }
  return t;
};

test('MEDIO: un hueco pendiente sigue pendiente al cambiar el mes con el residente arriba (previo no lo da por recuperado) y se recupera después', async () => {
  await conTemporal(async (raiz) => {
    const { proyectos, rutas, ilegible } = escenarioEnero(raiz);
    const reloj = { ahora: instante(2, 10, 30, 1, 2027) };
    const contador = crearContadorTokens({ proyectos, reloj: () => reloj.ahora, ...rutas });
    fs.chmodSync(ilegible, 0o000);
    try {
      await contador.esperarPrimeraPasada();
      await contador.leer(reloj.ahora, CTX);
      assert.equal(filasDe(rutas.historia).length, 2, 'todo enero: la recuperación falla y no se cierra nada');
      reloj.ahora = instante(1, 10, 30, 2, 2027); // llega febrero con el residente arriba y el permiso aún roto
      await hasta(contador, reloj.ahora);
      assert.equal(filasDe(rutas.historia).length, 2, 'con el hueco pendiente, el cambio de mes tampoco cierra enero de memoria');
      fs.chmodSync(ilegible, 0o600);
      reloj.ahora += 11 * MINUTO;
      await hasta(contador, reloj.ahora);
    } finally {
      fs.chmodSync(ilegible, 0o600);
      contador.detener();
    }
    const fechas = filasDe(rutas.historia).map((f) => f.fecha);
    assert.deepEqual(fechas.slice(2, 4), ['2026-12-20', '2027-01-01'], 'diciembre se recupera aunque ya haya cambiado el mes');
    assert.equal(fechas.at(-1), '2027-01-31');
  });
});

test('BAJO 1: si la lectura sale bien pero la ESCRITURA de la historia falla, no se da por recuperado: no cierra el mes en curso y reintenta', async () => {
  await conTemporal(async (raiz) => {
    const { proyectos, rutas } = escenarioEnero(raiz);
    const dias0 = leerTexto(rutas.historia);
    const reloj = { ahora: instante(2, 10, 30, 1, 2027) };
    const contador = crearContadorTokens({ proyectos, reloj: () => reloj.ahora, ...rutas });
    fs.chmodSync(rutas.historia, 0o644); // la historia no se escribe con permisos para otros
    try {
      await contador.esperarPrimeraPasada();
      await contador.leer(reloj.ahora, CTX);
      assert.equal(leerTexto(rutas.historia), dias0);
      fs.chmodSync(rutas.historia, 0o600);
      reloj.ahora += 11 * MINUTO;
      await contador.leer(reloj.ahora, CTX);
    } finally { contador.detener(); }
    assert.deepEqual(filasDe(rutas.historia).slice(2).map((f) => f.fecha), ['2026-12-20', '2027-01-01'], 'el reintento lo escribe');
  });
});
