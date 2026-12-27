// Cabos de #1164: aviso fijo cuando la historia por HORA es ilegible (B-5) y la historia que termina sin salto de línea (B-7). Datos inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SIN_RSS } from './apoyo/sin-rss.mjs';
import { leerHistoria, agregarDias } from '../../recolector/historia-tokens.mjs';
import { leerHoras, agregarHoras } from '../../recolector/historia-hora.mjs';
import { crearContadorTokens } from '../../recolector/tokens.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { instante, linea, montar } from './apoyo/transcripciones-tokens.mjs';

const fila = (hora, roles = { lider: 100 }) => ({ hora, roles });
const dia = (fecha) => ({ fecha, roles: { lider: [1, 2, 3, 4] }, origen: 'recolector' });

/** Un contador con una transcripción inventada y las historias que se le pasen; devuelve los avisos que registró y las cifras. */
async function leerConHistorias(raiz, historias) {
  const ahora = instante(12, 0, 30);
  fs.mkdirSync(path.join(raiz, 'proyectos'));
  montar(path.join(raiz, 'proyectos'), [{ conv: 'conv-l', lineas: [linea({ ms: instante(11, 9, 0), id: 'a', req: 'r-a', sesion: 'conv-l', uso: [7, 0, 0, 0] })] }], ahora);
  const avisos = [];
  const contador = crearContadorTokens({ rss: SIN_RSS, proyectos: path.join(raiz, 'proyectos'), reloj: () => ahora, registrar: (l) => avisos.push(l), ...historias });
  await contador.esperarPrimeraPasada();
  const t = await contador.leer(ahora, { roles: new Map([['conv-l', 'lider']]), estado: { sesiones: {}, nombres: {} } });
  contador.detener();
  return { avisos, t };
}

/** Un enlace simbólico: las dos historias lo rechazan como ilegible. */
function enlace(raiz, nombre) {
  fs.writeFileSync(path.join(raiz, `real-${nombre}`), '', { mode: 0o600 });
  fs.symlinkSync(path.join(raiz, `real-${nombre}`), path.join(raiz, nombre));
  return path.join(raiz, nombre);
}

test('B-5: con la historia por HORA ilegible (un enlace simbólico) el contador avisa con una línea fija, nunca en silencio', async () => {
  await conTemporal(async (raiz) => {
    const { avisos } = await leerConHistorias(raiz, { historiaHora: enlace(raiz, 'hora.jsonl') });
    assert.deepEqual(avisos.filter((l) => l.includes('historia')), ['aviso: tokens historia por hora ilegible']);
    assert.equal(avisos.join('').includes(raiz), false, 'la línea no lleva rutas');
  });
});

test('B-5: con las dos historias ilegibles salen los dos avisos, cada uno con su línea; con ninguna ilegible no sale ninguno', async () => {
  await conTemporal(async (raiz) => {
    const { avisos } = await leerConHistorias(raiz, { historia: enlace(raiz, 'dia.jsonl'), historiaHora: enlace(raiz, 'hora.jsonl') });
    assert.deepEqual(avisos.filter((l) => l.includes('historia')).sort(), ['aviso: tokens historia ilegible', 'aviso: tokens historia por hora ilegible']);
  });
  await conTemporal(async (raiz) => {
    const { avisos } = await leerConHistorias(raiz, { historia: path.join(raiz, 'dia.jsonl'), historiaHora: path.join(raiz, 'hora.jsonl') });
    assert.deepEqual(avisos.filter((l) => l.includes('historia')), [], 'archivos que faltan no son ilegibles');
  });
});

test('B-7: una historia por HORA que termina sin salto de línea no pierde la fila que se agrega después', async () => {
  await conTemporal(async (raiz) => {
    const ruta = path.join(raiz, 'hora.jsonl');
    fs.writeFileSync(ruta, JSON.stringify(fila('2026-12-01T05')), { mode: 0o600 });
    assert.equal((await agregarHoras(ruta, [fila('2026-12-01T06', { otras: 3 })])).valor, 1);
    const horas = (await leerHoras(ruta)).valor;
    assert.deepEqual([...horas.keys()], ['2026-12-01T05', '2026-12-01T06'], 'las dos filas siguen legibles');
    assert.equal(fs.readFileSync(ruta, 'utf8').endsWith('\n'), true);
  });
});

test('B-7: una historia por DÍA que termina sin salto de línea no pierde la fila que se agrega después', async () => {
  await conTemporal(async (raiz) => {
    const ruta = path.join(raiz, 'dia.jsonl');
    fs.writeFileSync(ruta, JSON.stringify(dia('2026-12-01')), { mode: 0o600 });
    assert.equal((await agregarDias(ruta, [dia('2026-12-02')])).valor, 1);
    const h = (await leerHistoria(ruta)).valor;
    assert.deepEqual([...h.dias.keys()], ['2026-12-01', '2026-12-02'], 'las dos filas siguen legibles');
    assert.equal(fs.readFileSync(ruta, 'utf8').endsWith('\n'), true);
  });
});

test('B-7: con el salto de línea de siempre, o con el archivo vacío, no se agrega ninguna línea en blanco', async () => {
  await conTemporal(async (raiz) => {
    const hora = path.join(raiz, 'hora.jsonl');
    fs.writeFileSync(hora, '', { mode: 0o600 });
    await agregarHoras(hora, [fila('2026-12-01T05')]);
    await agregarHoras(hora, [fila('2026-12-01T06')]);
    assert.equal(fs.readFileSync(hora, 'utf8').split('\n').length, 3, 'dos filas y el vacío final: ninguna línea en blanco en medio');
    const dias = path.join(raiz, 'dia.jsonl');
    fs.writeFileSync(dias, `${JSON.stringify(dia('2026-12-01'))}\n`, { mode: 0o600 });
    await agregarDias(dias, [dia('2026-12-02')]);
    assert.equal(fs.readFileSync(dias, 'utf8').split('\n').length, 3);
  });
});

test('B-7: con el modo abierto (644) una historia sin salto final se rechaza con MODO y no se toca, aunque ahora se abra en lectura y escritura', async () => {
  await conTemporal(async (raiz) => {
    const hora = path.join(raiz, 'hora.jsonl');
    const dias = path.join(raiz, 'dia.jsonl');
    fs.writeFileSync(hora, JSON.stringify(fila('2026-12-01T05')), { mode: 0o600 });
    fs.writeFileSync(dias, JSON.stringify(dia('2026-12-01')), { mode: 0o600 });
    fs.chmodSync(hora, 0o644);
    fs.chmodSync(dias, 0o644);
    const antes = [fs.readFileSync(hora, 'utf8'), fs.readFileSync(dias, 'utf8')];
    assert.deepEqual([(await agregarHoras(hora, [fila('2026-12-01T06')])).codigo, (await agregarDias(dias, [dia('2026-12-02')])).codigo], ['MODO', 'MODO']);
    assert.deepEqual([fs.readFileSync(hora, 'utf8'), fs.readFileSync(dias, 'utf8')], antes, 'no se escribió ni el salto de línea');
  });
});
