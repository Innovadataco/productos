// Tokens (monitor-4): el `usage` de las respuestas del asistente en las transcripciones de Claude Code, solo agregado.
// Todo con transcripciones inventadas en carpetas temporales; nada del disco real.
import test from 'node:test';
import { SIN_RSS } from './apoyo/sin-rss.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { crearAgregado, leerUso, TOPE_CLASE, TOPE_RESPUESTAS, DESCARTADA } from '../../recolector/tokens-agregado.mjs';
import { crearLector } from '../../recolector/tokens-lector.mjs';
import { crearContadorTokens, TOKENS_CALCULANDO } from '../../recolector/tokens.mjs';
import { instanteBogota, generada } from '../../recolector/tiempo.mjs';
import { MINUTO_MS } from '../../recolector/constantes.mjs';
import { validarMonitor } from '../../sitio/esquema/validar-monitor.mjs';
import { MONITOR_TOKENS_MAX, TOKENS_MINUTOS } from '../../sitio/esquema/monitor-esquema.mjs';
import { conTemporal } from './apoyo/temporal.mjs';

const instante = (dia, hora, minuto = 0, mes = 12) => instanteBogota({ anio: 2026, mes, dia, hora, minuto });
const AHORA = instante(17, 23, 59);

/** Una línea `assistant` inventada; `uso` en el orden salida, entrada, caché escrita, caché leída. */
function linea({ ms, id = 'msg_a', req = 'req_a', uso = [20, 10, 30, 40], extra = {}, tipo = 'assistant' }) {
  const [salida, entrada, escrita, leida] = uso;
  return JSON.stringify({
    type: tipo, sessionId: 'sesion-inventada-1', uuid: `u-${id}-${ms}`, requestId: req, timestamp: new Date(ms).toISOString(),
    message: { id, model: 'modelo-inventado', usage: { input_tokens: entrada, output_tokens: salida, cache_creation_input_tokens: escrita, cache_read_input_tokens: leida } },
    ...extra,
  });
}

function agregadoCon(lineas, ahoraMs = AHORA, mes = 12) {
  const a = crearAgregado({ anio: 2026, mes });
  for (const l of lineas) { const u = leerUso(l); if (u !== null && u !== DESCARTADA) a.sumar(u, ahoraMs); }
  return a;
}

test('agregación: una respuesta cuenta una vez (message.id + requestId), el día y el mes cortan en Bogotá y lo ajeno no suma', () => {
  const diez = instante(17, 10);
  const lineas = [
    linea({ ms: diez }), linea({ ms: diez }), // la misma respuesta repetida
    linea({ ms: diez + 1, uso: [25, 10, 30, 40] }), // la misma, con la salida ya completa: cuenta una sola, con el mayor valor
    linea({ ms: diez, id: 'msg_b', req: 'req_a', uso: [1, 1, 1, 1] }), // otro id con el mismo requestId: otra respuesta
    linea({ ms: instante(17, 23, 59) - 1000, id: 'msg_c', uso: [2, 0, 0, 0] }), // 23:58:59 del 17
    linea({ ms: instante(18, 0, 10), id: 'msg_d', uso: [4, 0, 0, 0] }), // 00:10 del 18, 11 min después de AHORA: reloj roto, se ignora
    linea({ ms: instante(1, 0, 0), id: 'msg_e', uso: [8, 0, 0, 0] }), // 00:00 del 1 de diciembre: entra
    linea({ ms: instante(1, 0, 0) - 1, id: 'msg_f', uso: [16, 0, 0, 0] }), // 23:59:59.999 del 30 de noviembre: no entra
    linea({ ms: instante(10, 12, 0, 11), id: 'msg_n', uso: [32, 0, 0, 0] }), // mitad de noviembre: no se cuela en el día 10 de diciembre
    linea({ ms: diez, id: 'msg_g', tipo: 'user' }), // no es del asistente
    linea({ ms: diez, id: 'msg_h', uso: [-1, 0, 0, 0] }), // negativo
    linea({ ms: diez, id: 'msg_i', uso: [1.5, 0, 0, 0] }), // no entero
    '{no es json "usage"', '', JSON.stringify({ type: 'assistant', timestamp: 'ayer', message: { usage: { output_tokens: 1 } } }),
    linea({ ms: diez, id: 'msg_s', extra: { isSidechain: true, sessionId: 'otra-sesion' }, uso: [0, 0, 0, 1] }), // subagente: cuenta
  ];
  const t = agregadoCon(lineas).instantanea(AHORA);
  assert.deepEqual(t.hoy.clases, { salida: 25 + 1 + 2, entrada: 10 + 1, cache_escrita: 30 + 1, cache_leida: 40 + 1 + 1 });
  assert.equal(t.hoy.fecha, '2026-12-17');
  assert.equal(t.hoy.por_hora[10], 25 + 10 + 30 + 40 + 4 + 1, 'las 10:00 de Bogotá');
  assert.equal(t.hoy.por_hora[23], 2, 'las 23:58 de Bogotá');
  assert.equal(t.hoy.por_hora.slice(11, 23).every((v) => v === 0), true);
  assert.equal(t.mes.mes, '2026-12');
  assert.equal(t.mes.por_dia.length, 31);
  assert.equal(t.mes.por_dia[0], 8, 'solo diciembre: el 30 de noviembre no entra');
  assert.equal(t.mes.por_dia[16], t.hoy.total);
  assert.equal(t.mes.por_dia[9], 0, 'noviembre no se cuela en el día 10 de diciembre');
  assert.equal(t.mes.total, 8 + t.hoy.total);
  assert.equal(t.mes.por_dia[17], 0, 'el 18 todavía no llega');
  assert.equal(t.mes.total, t.mes.por_dia.reduce((a, b) => a + b, 0));
  assert.equal(t.ultimo_dato, generada(instante(17, 23, 58)), 'la hora de la última respuesta contada, a la minuto');
  // el mismo conjunto en otra orden da lo mismo
  assert.deepEqual(agregadoCon([...lineas].reverse()).instantanea(AHORA), t);
  // y el resultado cuadra con el validador del contrato
  const monitor = JSON.parse(fs.readFileSync(new URL('../esquema/fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8'));
  assert.equal(validarMonitor(JSON.stringify({ ...monitor, generado: generada(AHORA), tokens: t })).ok, true);
});

test('«Ahora»: promedio por minuto de los últimos 5 minutos de Bogotá, redondeado; sin respuestas, 0 con el mes ya leído', () => {
  const g = instante(17, 12, 30);
  const m = (minutosAntes) => g - minutosAntes * MINUTO_MS;
  const a = agregadoCon([
    linea({ ms: m(0), id: 'm0', uso: [3, 0, 0, 0] }), linea({ ms: m(4), id: 'm4', uso: [4, 0, 0, 0] }),
    linea({ ms: m(5), id: 'm5', uso: [1000, 0, 0, 0] }), // fuera de la ventana: (generado − 5 min, generado]
    linea({ ms: m(1), id: 'm1', uso: [0, 0, 0, 5] }),
  ], g);
  assert.equal(a.instantanea(g).ahora_por_minuto, Math.round((3 + 4 + 5) / 5));
  assert.equal(agregadoCon([], g).instantanea(g).ahora_por_minuto, 0);
  // al pasar los minutos la ventana se mueve y la respuesta vieja sale
  assert.equal(a.instantanea(g + 10 * MINUTO_MS).ahora_por_minuto, 0);
});

test('monitor-5: los últimos minutos de ultimos_60_min cuadran con «Ahora» (la ventana de 5 minutos promediada) y la serie guarda 60 minutos', () => {
  // Arrange: respuestas en los 5 minutos de la ventana, una justo fuera de ella (hace 5) y una al borde de la hora (hace 59); una de hace 60 queda fuera
  const g = instante(17, 12, 30);
  const m = (minutosAntes) => g - minutosAntes * MINUTO_MS;
  const a = agregadoCon([
    linea({ ms: m(0), id: 'c0', uso: [3, 0, 0, 0] }), linea({ ms: m(1), id: 'c1', uso: [0, 0, 0, 5] }), linea({ ms: m(4), id: 'c4', uso: [4, 2, 0, 0] }),
    linea({ ms: m(5), id: 'c5', uso: [0, 0, 7, 0] }), linea({ ms: m(TOKENS_MINUTOS - 1), id: 'c59', uso: [11, 0, 0, 0] }), linea({ ms: m(TOKENS_MINUTOS), id: 'c60', uso: [13, 0, 0, 0] }),
  ], g);
  // Act
  const t = a.instantanea(g);
  const serie = t.ultimos_60_min;
  // Assert: coherencia con «Ahora»
  const ventana = serie.slice(-5);
  assert.equal(t.ahora_por_minuto, Math.round(ventana.reduce((x, y) => x + y, 0) / 5), 'los últimos 5 minutos de la serie, promediados, son «Ahora»');
  assert.deepEqual(ventana, [4 + 2, 0, 0, 5, 3], 'cada minuto suma las 4 clases');
  assert.equal(serie[serie.length - 6], 7, 'el minuto 6 desde el final es la respuesta de hace 5');
  assert.equal(serie[0], 11, 'el primer valor es el minuto actual menos 59');
  assert.equal(serie.length, TOKENS_MINUTOS);
  assert.equal(serie.reduce((x, y) => x + y, 0), 6 + 5 + 3 + 7 + 11, 'lo de hace 60 minutos no entra');
  // la ventana de «Ahora» no cambió por guardar más minutos: lo de hace 59 no entra en «Ahora»
  assert.equal(t.ahora_por_minuto, Math.round((6 + 5 + 3) / 5));
});

test('monitor-5: ultimos_60_min con el mes recién leído y sin respuestas son 60 ceros; al pasar los minutos la serie se desplaza', () => {
  const g = instante(17, 12, 30);
  const a = agregadoCon([linea({ ms: g, id: 'd0', uso: [9, 0, 0, 0] })], g);
  assert.deepEqual(agregadoCon([], g).instantanea(g).ultimos_60_min, Array.from({ length: TOKENS_MINUTOS }, () => 0));
  const desplazada = a.instantanea(g + 3 * MINUTO_MS).ultimos_60_min;
  assert.equal(desplazada[TOKENS_MINUTOS - 1 - 3], 9, 'tres minutos después la respuesta quedó 3 lugares antes del final');
  assert.equal(a.instantanea(g + TOKENS_MINUTOS * MINUTO_MS).ultimos_60_min.every((v) => v === 0), true, 'a los 60 minutos sale de la serie');
});

/** Una carpeta de proyectos inventada: sesión, subagente, y un archivo del mes pasado. */
function montar(raiz, { texto = '', subagente = '', viejo = '' } = {}) {
  const proyecto = path.join(raiz, 'proyecto-inventado-uno');
  fs.mkdirSync(path.join(proyecto, 'sesion-uno', 'subagents'), { recursive: true });
  fs.writeFileSync(path.join(proyecto, 'sesion-uno.jsonl'), texto);
  fs.writeFileSync(path.join(proyecto, 'sesion-uno', 'subagents', 'agent-a.jsonl'), subagente);
  fs.writeFileSync(path.join(proyecto, 'viejo.jsonl'), viejo);
  const antes = new Date(instante(20, 0, 0, 11));
  fs.utimesSync(path.join(proyecto, 'viejo.jsonl'), antes, antes);
  return proyecto;
}

test('lector y contador: leen sesiones y subagentes del mes por partes, dicen «calculando» hasta terminar y siguen lo que se agrega', async () => {
  await conTemporal(async (raiz) => {
    const ms = instante(17, 9);
    const proyecto = montar(raiz, {
      texto: `${linea({ ms, id: 'msg_1', uso: [10, 0, 0, 0] })}\n${linea({ ms, id: 'msg_1', uso: [10, 0, 0, 0] })}\n`,
      subagente: `${linea({ ms, id: 'msg_s1', uso: [0, 7, 0, 0] })}\n`,
      viejo: `${linea({ ms: instante(20, 9, 0, 11), id: 'msg_v', uso: [99, 0, 0, 0] })}\n`,
    });
    // trozos de 64 bytes y un presupuesto corto: la pasada necesita varias llamadas
    const agregado = crearAgregado({ anio: 2026, mes: 12 });
    const lector = crearLector({ rss: SIN_RSS, proyectos: raiz, agregado, tamanoTrozo: 64 });
    const primera = await lector.avanzar({ ahoraMs: AHORA, presupuestoBytes: 100 });
    assert.equal(primera.terminado, false, 'con 100 bytes de presupuesto no termina');
    let vueltas = 0;
    let r = primera;
    while (!r.terminado && vueltas < 50) { r = await lector.avanzar({ ahoraMs: AHORA, presupuestoBytes: 100 }); vueltas += 1; }
    assert.equal(r.terminado, true);
    assert.equal(agregado.instantanea(AHORA).hoy.total, 10 + 7, 'sesión + subagente; el archivo de noviembre no se lee y el duplicado no suma');
    // una línea que llega partida espera a la siguiente lectura, y un archivo que se acorta no duplica
    const larga = linea({ ms: instante(17, 11), id: 'msg_2', uso: [5, 0, 0, 0] });
    fs.appendFileSync(path.join(proyecto, 'sesion-uno.jsonl'), larga.slice(0, 40));
    assert.equal((await lector.avanzar({ ahoraMs: AHORA, presupuestoBytes: 1 << 20 })).terminado, true);
    assert.equal(agregado.instantanea(AHORA).hoy.total, 17, 'media línea no cuenta');
    fs.appendFileSync(path.join(proyecto, 'sesion-uno.jsonl'), `${larga.slice(40)}\n`);
    await lector.avanzar({ ahoraMs: AHORA, presupuestoBytes: 1 << 20 });
    assert.equal(agregado.instantanea(AHORA).hoy.total, 22);
    fs.writeFileSync(path.join(proyecto, 'sesion-uno.jsonl'), `${linea({ ms, id: 'msg_1', uso: [10, 0, 0, 0] })}\n`);
    await lector.avanzar({ ahoraMs: AHORA, presupuestoBytes: 1 << 20 });
    assert.equal(agregado.instantanea(AHORA).hoy.total, 22, 'releer desde cero no cuenta dos veces lo ya visto');
  });
});

test('contador: «calculando» mientras corre la primera pasada, null sin carpeta y las cifras completas al terminar', async () => {
  await conTemporal(async (raiz) => {
    montar(raiz, { texto: `${linea({ ms: instante(17, 9), id: 'msg_1', uso: [10, 0, 0, 0] })}\n` });
    let liberar;
    const pausa = new Promise((resolver) => { liberar = resolver; });
    const contador = crearContadorTokens({ rss: SIN_RSS, proyectos: raiz, reloj: () => AHORA, pausar: () => pausa });
    assert.deepEqual(await contador.leer(AHORA), TOKENS_CALCULANDO, 'antes de que termine la primera pasada');
    assert.deepEqual(TOKENS_CALCULANDO, { fuente: 'claude-code-mac', calculando: true });
    liberar();
    await contador.esperarPrimeraPasada();
    const t = await contador.leer(AHORA);
    assert.equal(t.calculando, undefined);
    assert.equal(t.hoy.total, 10);
    contador.detener();
    const sinCarpeta = crearContadorTokens({ rss: SIN_RSS, proyectos: path.join(raiz, 'no-existe'), reloj: () => AHORA });
    await sinCarpeta.esperarPrimeraPasada();
    assert.equal(await sinCarpeta.leer(AHORA), null, 'sin carpeta no hay dato: nunca ceros');
    sinCarpeta.detener();
    assert.equal(await crearContadorTokens({ rss: SIN_RSS, proyectos: null }).leer(AHORA), null);
    // al cambiar el mes vuelve a «calculando» y empieza el mes nuevo desde cero
    let ahora = AHORA;
    const mensual = crearContadorTokens({ rss: SIN_RSS, proyectos: raiz, reloj: () => ahora });
    await mensual.esperarPrimeraPasada();
    assert.equal((await mensual.leer(AHORA)).hoy.total, 10);
    ahora = instanteBogota({ anio: 2027, mes: 1, dia: 1, hora: 0, minuto: 5 });
    assert.deepEqual(await mensual.leer(ahora), TOKENS_CALCULANDO);
    await mensual.esperarPrimeraPasada();
    const enero = await mensual.leer(ahora);
    assert.equal(enero.mes.mes, '2027-01');
    assert.equal(enero.mes.total, 0);
    assert.equal(enero.ultimo_dato, null);
    mensual.detener();
  });
});

test('privacidad: lo que sale de los tokens no lleva ids, sesiones, rutas, proyectos ni modelos', async () => {
  await conTemporal(async (raiz) => {
    const ms = instante(17, 9);
    montar(raiz, {
      texto: `${linea({ ms, id: 'msg_idsecreto1', req: 'req_idsecreto2', uso: [10, 0, 0, 0], extra: { cwd: '/ruta/inventada/secreta', sessionId: 'sesion-secreta-9' } })}\n`,
      subagente: `${linea({ ms, id: 'msg_idsecreto3', req: 'req_idsecreto4', uso: [0, 7, 0, 0], extra: { isSidechain: true } })}\n`,
    });
    const contador = crearContadorTokens({ rss: SIN_RSS, proyectos: raiz, reloj: () => AHORA });
    await contador.esperarPrimeraPasada();
    const t = await contador.leer(AHORA);
    contador.detener();
    const texto = JSON.stringify(t);
    for (const ajeno of ['idsecreto', 'sesion-secreta', 'sesion-uno', '/ruta/', 'proyecto-inventado', 'modelo-inventado', 'agent-a', raiz]) {
      assert.equal(texto.includes(ajeno), false, ajeno);
    }
    assert.deepEqual(Object.keys(t).sort(), ['ahora_por_minuto', 'fuente', 'hoy', 'mes', 'por_rol', 'sin_leer', 'ultimo_dato', 'ultimos_60_min']);
    assert.deepEqual(Object.keys(t.hoy).sort(), ['clases', 'fecha', 'por_hora', 'total']);
    assert.deepEqual(Object.keys(t.mes).sort(), ['mes', 'por_dia', 'total']);
    assert.equal(leerUso(linea({ ms, id: 'msg_x' })).clave.includes('msg_x'), true, 'la clave existe solo en memoria');
  });
});

test('lector hostil: no sigue enlaces, ignora lo muy profundo, salta líneas gigantes y valores ajenos', async () => {
  await conTemporal(async (fuera) => {
    const ms = instante(17, 9);
    const raiz = path.join(fuera, 'proyectos');
    fs.mkdirSync(raiz);
    const proyecto = montar(raiz, { texto: `${linea({ ms, id: 'msg_ok', uso: [10, 0, 0, 0] })}\n` });
    const ajena = path.join(fuera, 'ajena');
    fs.mkdirSync(ajena);
    fs.writeFileSync(path.join(ajena, 'otra.jsonl'), `${linea({ ms, id: 'msg_enlace', uso: [2 ** 20, 0, 0, 0] })}\n`);
    fs.symlinkSync(ajena, path.join(proyecto, 'enlace-carpeta'));
    fs.symlinkSync(path.join(ajena, 'otra.jsonl'), path.join(proyecto, 'enlace-archivo.jsonl'));
    const hondo = path.join(proyecto, 'a', 'b', 'c', 'd', 'e');
    fs.mkdirSync(hondo, { recursive: true });
    fs.writeFileSync(path.join(hondo, 'hondo.jsonl'), `${linea({ ms, id: 'msg_hondo', uso: [2 ** 20, 0, 0, 0] })}\n`);
    const gigante = `{"type":"assistant","usage":"${'x'.repeat(3 * 1024 * 1024)}"}\n`;
    fs.writeFileSync(path.join(proyecto, 'gigante.jsonl'), `${gigante}${linea({ ms, id: 'msg_tras_gigante', uso: [5, 0, 0, 0] })}\n`);
    fs.writeFileSync(path.join(proyecto, 'ajeno.jsonl'), [
      linea({ ms, id: 'msg_enorme', uso: [2 ** 40, 0, 0, 0] }), linea({ ms, id: 'msg_nan', uso: [NaN, 0, 0, 0] }), linea({ ms, id: 'msg_neg', uso: [-5, 0, 0, 0] }),
      linea({ ms, id: '__proto__', req: 'constructor', uso: [3, 0, 0, 0] }),
    ].join('\n').concat('\n'));
    const agregado = crearAgregado({ anio: 2026, mes: 12 });
    const lector = crearLector({ rss: SIN_RSS, proyectos: raiz, agregado });
    let r;
    do { r = await lector.avanzar({ ahoraMs: AHORA }); } while (!r.terminado);
    // suma: la respuesta buena (10), la de después de la línea gigante (5) y la de claves raras (3); el valor enorme, NaN y negativo no cuentan
    assert.equal(agregado.instantanea(AHORA).hoy.total, 10 + 5 + 3);
  });
});

test('topes: más respuestas distintas de las que se recuerdan dejan el agregado en «sin dato», nunca en una cifra a medias', async () => {
  const tope = 1000 * 1000;
  const a = crearAgregado({ anio: 2026, mes: 12 });
  const uso = (i) => ({ ms: instante(17, 9), clave: `k${i}`, clases: [1, 0, 0, 0] });
  for (let i = 0; i < tope; i += 1) a.sumar(uso(i), AHORA);
  assert.equal(a.instantanea(AHORA).hoy.total, tope, 'justo en el tope todavía cuenta');
  assert.equal(a.sumar(uso(tope), AHORA), false);
  assert.equal(a.instantanea(AHORA), null, 'pasado el tope no se da una cifra a medias');
});

test('lo escrito mientras el lector avanza no se pierde: una línea con hora un poco posterior a la corrida sale en la corrida siguiente', () => {
  const a = crearAgregado({ anio: 2026, mes: 12 });
  const antes = instante(17, 12, 0);
  for (const [id, ms, n] of [['msg_p', antes, 10], ['msg_q', antes + 2000, 500]]) a.sumar(leerUso(linea({ ms, id, uso: [n, 0, 0, 0] })), antes);
  assert.equal(a.instantanea(antes).hoy.total, 510, 'la segunda línea es de la misma hora: ya cuenta en «hoy»');
  assert.equal(a.instantanea(antes).ultimo_dato, generada(antes), 'el último dato nunca pasa de la hora de la corrida');
  const b = crearAgregado({ anio: 2026, mes: 12 });
  const medianoche = instante(17, 23, 59);
  b.sumar(leerUso(linea({ ms: medianoche + 90 * 1000, id: 'msg_r', uso: [7, 0, 0, 0] })), medianoche);
  assert.equal(b.instantanea(medianoche).hoy.total, 0, 'una línea del día siguiente no cuenta en el día de la corrida');
  assert.equal(b.instantanea(medianoche + 2 * MINUTO_MS).hoy.total, 7, 'y sí en la corrida que ya es de ese día');
});

test('cifras del orden real: ~742 M en el día y ~2.548 M en el mes (y hasta 1.000 M y 3.000 M) se muestran, no salen «sin dato»; el tope es por respuesta, no sobre las sumas', () => {
  const MEGA = 1000 * 1000;
  const monitor = JSON.parse(fs.readFileSync(new URL('../esquema/fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8'));
  const respuestas = (dia, cuantas, hora = 9) => Array.from({ length: cuantas }, (_, i) => linea({ ms: instante(dia, hora, i % 60), id: `msg_${dia}_${hora}_${i}`, req: `req_${dia}_${hora}_${i}`, uso: [0, 0, 0, TOPE_CLASE] }));
  // 6 respuestas de 2^27 hoy (805 M) y 14 antes (1.879 M): hoy ~805 M y mes ~2.684 M
  const t = agregadoCon([...respuestas(17, 6), ...respuestas(3, 7), ...respuestas(9, 7, 15)]).instantanea(AHORA);
  assert.notEqual(t, null);
  assert.equal(t.hoy.total, 6 * TOPE_CLASE);
  assert.ok(t.hoy.total > 742 * MEGA && t.mes.total > 2548 * MEGA);
  assert.equal(t.mes.total, 20 * TOPE_CLASE);
  assert.equal(validarMonitor(JSON.stringify({ ...monitor, generado: generada(AHORA), tokens: t })).ok, true);
  // y por encima: 1.000 M en el día y 3.000 M en el mes
  const grande = agregadoCon([...respuestas(17, 8), ...respuestas(3, 8), ...respuestas(9, 8, 15)]).instantanea(AHORA);
  const GIGA = MEGA * (10 ** 3);
  assert.ok(grande.hoy.total > GIGA && grande.mes.total > 3 * GIGA);
  assert.equal(validarMonitor(JSON.stringify({ ...monitor, generado: generada(AHORA), tokens: grande })).ok, true);
  // los topes, juntos, nunca pueden pasar del máximo del esquema
  assert.ok(4 * TOPE_CLASE * TOPE_RESPUESTAS < MONITOR_TOKENS_MAX);
});

test('una respuesta con una cifra mayor que el tope por respuesta se descarta y se cuenta aparte, sin tumbar el total', async () => {
  const ms = instante(17, 9);
  assert.equal(leerUso(linea({ ms, id: 'msg_x', uso: [TOPE_CLASE + 1, 0, 0, 0] })), DESCARTADA);
  assert.equal(leerUso(linea({ ms, id: 'msg_y', uso: [TOPE_CLASE, 0, 0, 0] })).clases[0], TOPE_CLASE, 'justo en el tope sí cuenta');
  await conTemporal(async (raiz) => {
    montar(raiz, { texto: [
      linea({ ms, id: 'msg_a', uso: [10, 0, 0, 0] }), linea({ ms, id: 'msg_b', uso: [TOPE_CLASE + 1, 0, 0, 0] }), linea({ ms, id: 'msg_c', uso: [-3, 0, 0, 0] }), linea({ ms, id: 'msg_d', uso: [5, 0, 0, 0] }),
    ].join('\n').concat('\n') });
    const agregado = crearAgregado({ anio: 2026, mes: 12 });
    const lector = crearLector({ rss: SIN_RSS, proyectos: raiz, agregado });
    let r;
    do { r = await lector.avanzar({ ahoraMs: AHORA }); } while (!r.terminado);
    assert.equal(lector.descartadas(), 2);
    assert.equal(agregado.instantanea(AHORA).hoy.total, 15, 'el total sigue y solo le falta lo descartado');
  });
});

test('sin_leer: un archivo y una subcarpeta ilegibles se cuentan, el total NO es «sin dato» y con todo legible vale 0', async () => {
  await conTemporal(async (raiz) => {
    const ms = instante(17, 9);
    const proyecto = montar(raiz, { texto: `${linea({ ms, id: 'msg_1', uso: [10, 0, 0, 0] })}\n` });
    const cerrado = path.join(proyecto, 'cerrado.jsonl');
    fs.writeFileSync(cerrado, `${linea({ ms, id: 'msg_2', uso: [1, 0, 0, 0] })}\n`);
    const cerrada = path.join(proyecto, 'cerrada');
    fs.mkdirSync(cerrada);
    fs.writeFileSync(path.join(cerrada, 'dentro.jsonl'), `${linea({ ms, id: 'msg_3', uso: [7, 0, 0, 0] })}\n`);
    const leer = async () => {
      const avisos = [];
      const contador = crearContadorTokens({ rss: SIN_RSS, proyectos: raiz, reloj: () => AHORA, registrar: (l) => avisos.push(l) });
      await contador.esperarPrimeraPasada();
      const t = await contador.leer(AHORA);
      contador.detener();
      return { t, avisos };
    };
    const sano = await leer();
    assert.equal(sano.t.sin_leer, 0, 'todo legible: 0');
    assert.equal(sano.t.hoy.total, 18);
    assert.deepEqual(Object.keys(sano.t), ['fuente', 'ahora_por_minuto', 'ultimos_60_min', 'hoy', 'mes', 'sin_leer', 'ultimo_dato', 'por_rol']);
    try {
      fs.chmodSync(cerrado, 0);
      fs.chmodSync(cerrada, 0);
      const parcial = await leer();
      assert.notEqual(parcial.t, null, 'una cifra parcial no es «sin dato»');
      assert.equal(parcial.t.calculando, undefined);
      assert.equal(parcial.t.sin_leer, 2, 'el archivo y la subcarpeta');
      assert.equal(parcial.t.hoy.total, 10, 'solo lo que se pudo leer');
      assert.equal(validarMonitor(JSON.stringify({ ...JSON.parse(fs.readFileSync(new URL('../esquema/fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8')), generado: generada(AHORA), tokens: parcial.t })).ok, true);
      assert.ok(parcial.avisos.includes('aviso: tokens no disponibles'), 'y el aviso fijo sigue saliendo por el log');
    } finally {
      fs.chmodSync(cerrado, 0o600);
      fs.chmodSync(cerrada, 0o700);
    }
  });
});

test('sin_leer: una carpeta que lista los nombres pero no deja inspeccionarlos (modo r--) cuenta cada archivo, no es un subconteo silencioso', async () => {
  await conTemporal(async (raiz) => {
    const ms = instante(17, 9);
    const proyecto = montar(raiz, { texto: `${linea({ ms, id: 'msg_1', uso: [10, 0, 0, 0] })}\n` });
    const cerrada = path.join(proyecto, 'solo-lista');
    fs.mkdirSync(cerrada);
    for (const n of ['a.jsonl', 'b.jsonl']) fs.writeFileSync(path.join(cerrada, n), `${linea({ ms, id: `msg_${n}`, uso: [5, 0, 0, 0] })}\n`);
    try {
      fs.chmodSync(cerrada, 0o400);
      const contador = crearContadorTokens({ rss: SIN_RSS, proyectos: raiz, reloj: () => AHORA, registrar: () => {} });
      await contador.esperarPrimeraPasada();
      const t = await contador.leer(AHORA);
      contador.detener();
      assert.notEqual(t, null);
      assert.equal(t.sin_leer, 2, 'los dos archivos que no se pudieron inspeccionar');
      assert.equal(t.hoy.total, 10);
    } finally {
      fs.chmodSync(cerrada, 0o700);
    }
  });
});

test('sin_leer: con un solo contador no crece con lecturas seguidas, se recupera al poder leer y no inventa ceros', async () => {
  await conTemporal(async (raiz) => {
    const ms = instante(17, 9);
    const proyecto = montar(raiz, { texto: `${linea({ ms, id: 'msg_1', uso: [10, 0, 0, 0] })}\n` });
    const cerrado = path.join(proyecto, 'cerrado.jsonl');
    fs.writeFileSync(cerrado, `${linea({ ms, id: 'msg_2', uso: [5, 0, 0, 0] })}\n`);
    const contador = crearContadorTokens({ rss: SIN_RSS, proyectos: raiz, reloj: () => AHORA, registrar: () => {} });
    try {
      fs.chmodSync(cerrado, 0);
      await contador.esperarPrimeraPasada();
      const lecturas = [];
      for (let i = 0; i < 3; i += 1) lecturas.push((await contador.leer(AHORA)).sin_leer);
      assert.deepEqual(lecturas, [1, 1, 1], 'la foto de la ultima pasada, no una suma');
      fs.chmodSync(cerrado, 0o600);
      const sano = await contador.leer(AHORA);
      assert.equal(sano.sin_leer, 0, 'al poder leerlo vuelve a 0');
      assert.equal(sano.hoy.total, 15, 'y su consumo entra una sola vez');
    } finally {
      fs.chmodSync(cerrado, 0o600);
      contador.detener();
    }
  });
});
