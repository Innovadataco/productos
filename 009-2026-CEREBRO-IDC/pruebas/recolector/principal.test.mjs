import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { ejecutar } from '../../recolector/principal.mjs';
import { SALIDAS, OPCIONES } from '../../recolector/config.mjs';
import { crearGit } from '../../recolector/git.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { entorno } from './apoyo/repo-git.mjs';
import { validarFoto as simulado } from './apoyo/validar-simulado.mjs';
import { montarEscenario, listar, AHORA } from './apoyo/escenario.mjs';

const PRINCIPAL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../recolector/principal.mjs');
const git = crearGit({ entorno: entorno(AHORA) });
const NOMBRE_OPCION = {
  '--odin': 'odin', '--bandeja': 'bandeja', '--sesiones-log': 'sesionesLog', '--proyectos': 'proyectos', '--vigia': 'vigia',
  '--repo-codigo': 'repoCodigo', '--repo-gestion': 'repoGestion', '--estado': 'estado', '--entrega': 'entrega',
  '--python': 'python', '--detector-vivo': 'detectorVivo', '--detector-r2f': 'detectorR2f',
};
const argvDe = (config) => OPCIONES.flatMap((o) => [o, config[NOMBRE_OPCION[o]]]);
const conValidador = (validarFoto) => ({ ahoraMs: AHORA, git, cargarValidador: async () => ({ validarFoto }) });

test('principal: sin argumentos, con opciones de menos o desconocidas sale con 20 sin tocar nada', async () => {
  for (const argv of [[], ['--odin', '/x'], ['--otra', '/x'], ['solo-texto']]) {
    assert.equal(await ejecutar(argv, conValidador(simulado)), SALIDAS.CONFIG, JSON.stringify(argv));
  }
});

test('principal: con todo en orden sale con 0 y deja la foto entregada', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d);
    assert.equal(await ejecutar(argvDe(esc.config), conValidador(simulado)), 0);
    assert.deepEqual(listar(esc.rutas.entrega), ['foto.json']);
  });
});

test('principal: el orden de las opciones no importa', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d);
    const pares = OPCIONES.map((o) => [o, esc.config[NOMBRE_OPCION[o]]]).reverse().flat();
    assert.equal(await ejecutar(pares, conValidador(simulado)), 0);
  });
});

test('principal: un validador que rechaza sale con 31 y sin entrega', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d);
    assert.equal(await ejecutar(argvDe(esc.config), conValidador(() => ({ ok: false, codigo: 'CAMPO' }))), SALIDAS.ESQUEMA_RECHAZA);
    assert.deepEqual(listar(esc.rutas.entrega), []);
  });
});

test('principal: si el validador no se puede cargar o no trae validarFoto sale con 32', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d);
    const argv = argvDe(esc.config);
    const sin = { ahoraMs: AHORA, git, cargarValidador: async () => ({}) };
    const roto = { ahoraMs: AHORA, git, cargarValidador: async () => { throw new Error('no existe secreto-1'); } };
    const noFuncion = { ahoraMs: AHORA, git, cargarValidador: async () => ({ validarFoto: 'no' }) };
    for (const op of [sin, roto, noFuncion]) assert.equal(await ejecutar(argv, op), SALIDAS.ESQUEMA_FALLA);
    assert.deepEqual(listar(esc.rutas.entrega), []);
  });
});

test('principal: la falla de una fuente se traduce a su codigo de salida', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d);
    fs.rmSync(path.join(esc.rutas.vigia, 'PI'));
    assert.equal(await ejecutar(argvDe(esc.config), conValidador(simulado)), SALIDAS.VIGIA);
  });
});

test('principal: nunca lanza, aunque el validador lance', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d);
    const codigo = await ejecutar(argvDe(esc.config), conValidador(() => { throw new Error('x'); }));
    assert.equal(codigo, SALIDAS.ESQUEMA_FALLA);
  });
});

test('principal como programa: sin argumentos sale con 20 y no imprime nada', async () => {
  const ejecutarNode = promisify(execFile);
  await assert.rejects(ejecutarNode(process.execPath, [PRINCIPAL]), (err) => {
    assert.equal(err.code, SALIDAS.CONFIG);
    assert.equal(err.stdout, '');
    assert.equal(err.stderr, '');
    return true;
  });
});

test('principal como programa: con opciones malas sale con 20 y no imprime nada, ni el valor recibido', async () => {
  const ejecutarNode = promisify(execFile);
  await assert.rejects(ejecutarNode(process.execPath, [PRINCIPAL, '--odin', 'secreto-relativo']), (err) => {
    assert.equal(err.code, SALIDAS.CONFIG);
    assert.equal(err.stdout + err.stderr, '');
    return true;
  });
});
