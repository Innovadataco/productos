// Escritor único: `--reconstruir-tokens` se corre con el recolector DETENIDO. Con el candado del residente tomado por un dueño vivo no escribe nada, imprime una línea
// fija y sale distinto de 0; con el candado libre o de un dueño muerto reconstruye; y nunca deja su propio candado colgado. Datos inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ejecutar, SALIDA_RESIDENTE_ACTIVO } from '../../recolector/principal.mjs';
import { OPCIONES } from '../../recolector/config.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { instante, linea, montar } from './apoyo/transcripciones-tokens.mjs';

const HOY = instante(3, 10, 0);
const PID_DUENO_VIVO = process.ppid;
const PID_PROPIO = process.pid + 1; // otro proceso que reconstruye (el que prueba hace de «otro»); el dueño vivo es el padre del que prueba

/** Argumentos de `principal.mjs` con rutas inventadas, una transcripción inventada y la carpeta de estado creada. */
function preparar(raiz, { conLog = true } = {}) {
  const proyectos = path.join(raiz, 'proyectos');
  fs.mkdirSync(proyectos);
  montar(proyectos, [{ conv: 'conv-r', lineas: [linea({ ms: instante(1, 9, 0), id: 'a', req: 'r-a', sesion: 'conv-r', uso: [2, 0, 0, 0] })] }], HOY);
  const log = path.join(raiz, 'sesiones.log');
  if (conLog) fs.writeFileSync(log, '2026-12-01 09:00:00 ROL conv-r lider\n');
  const estado = path.join(raiz, 'estado');
  fs.mkdirSync(estado);
  const rutas = Object.fromEntries(OPCIONES.map((o) => [o, path.join(raiz, `ficticio${o}`)]));
  Object.assign(rutas, { '--sesiones-log': log, '--proyectos': proyectos, '--estado': estado, '--entrega': path.join(raiz, 'entrega') });
  const historia = path.join(raiz, 'dia.jsonl');
  return { argv: [...Object.entries(rutas).flat(), '--reconstruir-tokens', '2026-11-28', '--historia-tokens', historia], estado, historia, candado: path.join(estado, 'recolector.candado') };
}
const tomarComo = (candado, pid) => { fs.mkdirSync(candado, { mode: 0o700 }); fs.writeFileSync(path.join(candado, 'pid'), `${pid}\n`); };

test('con el candado de un residente vivo: falla (salida distinta de 0), línea fija sin rutas ni ids y no escribe nada ni toca el candado', async () => {
  await conTemporal(async (raiz) => {
    const p = preparar(raiz);
    tomarComo(p.candado, PID_DUENO_VIVO);
    const salida = [];
    const codigo = await ejecutar(p.argv, { ahoraMs: HOY, pid: PID_PROPIO, escribir: (l) => salida.push(l) });
    assert.equal(codigo, SALIDA_RESIDENTE_ACTIVO);
    assert.notEqual(codigo, 0);
    assert.equal(salida.length, 1);
    assert.match(salida[0], /^tokens no reconstruidos · el recolector esta en marcha/);
    for (const ajeno of [raiz, 'conv-', String(PID_DUENO_VIVO), 'lider']) assert.equal(salida[0].includes(ajeno), false, ajeno);
    assert.equal(fs.existsSync(p.historia), false, 'no escribió nada');
    assert.equal(fs.readFileSync(path.join(p.candado, 'pid'), 'utf8').trim(), String(PID_DUENO_VIVO), 'el candado del residente sigue siendo suyo');
  });
});

test('con el candado libre reconstruye y lo deja libre; con el de un dueño muerto lo reclama y también lo deja libre', async () => {
  await conTemporal(async (raiz) => {
    const p = preparar(raiz);
    const salida = [];
    assert.equal(await ejecutar(p.argv, { ahoraMs: HOY, pid: PID_PROPIO, escribir: (l) => salida.push(l) }), 0);
    assert.match(salida[0], /^tokens reconstruidos · días: /);
    assert.equal(fs.existsSync(p.historia), true);
    assert.equal(fs.existsSync(p.candado), false, 'candado liberado');
  });
  await conTemporal(async (raiz) => {
    const p = preparar(raiz);
    tomarComo(p.candado, 2 ** 22 - 1); // un pid que no existe
    assert.equal(await ejecutar(p.argv, { ahoraMs: HOY, pid: PID_PROPIO, escribir: () => {} }), 0);
    assert.equal(fs.existsSync(p.candado), false);
  });
});

test('si la reconstrucción falla (sin sesiones.log) no deja su candado colgado', async () => {
  await conTemporal(async (raiz) => {
    const p = preparar(raiz, { conLog: false });
    const salida = [];
    assert.equal(await ejecutar(p.argv, { ahoraMs: HOY, pid: PID_PROPIO, escribir: (l) => salida.push(l) }), 1);
    assert.equal(fs.existsSync(p.candado), false, 'liberado aunque falló');
    assert.equal(fs.existsSync(p.historia), false);
    assert.deepEqual(salida, ['tokens no reconstruidos · no se pudo leer sesiones.log'], 'motivo fijo, sin rutas ni ids');
  });
});

test('sin carpeta de estado no puede tomar el candado: falla con línea fija y sin escribir', async () => {
  await conTemporal(async (raiz) => {
    const p = preparar(raiz);
    fs.rmSync(p.estado, { recursive: true });
    const salida = [];
    assert.equal(await ejecutar(p.argv, { ahoraMs: HOY, pid: PID_PROPIO, escribir: (l) => salida.push(l) }), 1);
    assert.deepEqual(salida, ['tokens no reconstruidos · no se pudo tomar el candado del recolector']);
    assert.equal(fs.existsSync(p.historia), false);
  });
});
