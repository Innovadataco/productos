import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { crearTemporal, borrar, conTemporal } from './apoyo/temporal.mjs';
import { crearRepo, confirmar, borrarArchivo, revParse, fijarRefRemoto, entorno } from './apoyo/repo-git.mjs';
import { escribirEjecutable } from './apoyo/falsos.mjs';
import { validarFoto, CODIGOS } from './apoyo/validar-simulado.mjs';

const ejecutar = promisify(execFile);

test('apoyo: crearTemporal crea una carpeta nueva dentro del temporal del sistema y borrar la quita', async () => {
  const dir = await crearTemporal('recol-');
  assert.ok(dir.startsWith(fs.realpathSync(os.tmpdir())));
  assert.ok(fs.statSync(dir).isDirectory());
  await borrar(dir);
  assert.equal(fs.existsSync(dir), false);
});

test('apoyo: conTemporal borra la carpeta aunque la funcion falle', async () => {
  let vista = '';
  await assert.rejects(conTemporal(async (d) => { vista = d; throw new Error('x'); }));
  assert.ok(vista.length > 0);
  assert.equal(fs.existsSync(vista), false);
});

test('apoyo: conTemporal devuelve lo que devuelve la funcion', async () => {
  assert.equal(await conTemporal(async () => 42), 42);
});

test('apoyo: borrar se niega a borrar fuera del temporal del sistema', async () => {
  await assert.rejects(borrar('/Users'));
  await assert.rejects(borrar(''));
});

test('apoyo: el repo de prueba usa fecha y autor fijos y no toca la configuracion global', async () => {
  await conTemporal(async (d) => {
    const repo = crearRepo(path.join(d, 'r'));
    const sha = confirmar(repo, { archivos: { 'a/x.txt': 'uno\n' }, mensaje: 'inicial', ms: 1_700_000_000_000 });
    assert.match(sha, /^[0-9a-f]{40}$/);
    const salida = execFileSync('git', ['log', '-1', '--format=%ct|%an|%ae|%s'], { cwd: repo, env: entorno(0), encoding: 'utf8' });
    assert.equal(salida.trim(), '1700000000|Prueba|prueba@example.invalid|inicial');
    assert.equal(entorno(0).GIT_CONFIG_GLOBAL, '/dev/null');
    assert.equal(entorno(0).GIT_CONFIG_NOSYSTEM, '1');
    assert.equal(fs.existsSync(path.join(repo, '.git', 'hooks', 'pre-commit')), false);
  });
});

test('apoyo: borrarArchivo, revParse y fijarRefRemoto manejan el repo de prueba', async () => {
  await conTemporal(async (d) => {
    const repo = crearRepo(path.join(d, 'r'));
    const a = confirmar(repo, { archivos: { 'x.txt': '1' }, mensaje: 'a', ms: 1_700_000_000_000 });
    const b = confirmar(repo, { archivos: { 'y.txt': '2' }, mensaje: 'b', ms: 1_700_000_100_000 });
    assert.equal(revParse(repo, 'HEAD'), b);
    fijarRefRemoto(repo, 'origin/main', a);
    assert.equal(revParse(repo, 'origin/main'), a);
    borrarArchivo(repo, 'y.txt');
    const c = confirmar(repo, { archivos: {}, mensaje: 'c', ms: 1_700_000_200_000 });
    assert.notEqual(c, b);
    assert.equal(fs.existsSync(path.join(repo, 'y.txt')), false);
  });
});

test('apoyo: escribirEjecutable deja un script que corre y devuelve su salida', async () => {
  await conTemporal(async (d) => {
    const ruta = path.join(d, 'falso.sh');
    await escribirEjecutable(ruta, '#!/bin/sh\necho hola\n');
    assert.equal(fs.statSync(ruta).mode & 0o777, 0o755);
    const { stdout } = await ejecutar(ruta);
    assert.equal(stdout, 'hola\n');
  });
});

test('apoyo: el validador simulado acepta una foto minima y nunca lanza', () => {
  const buena = validarFoto('{"esquema":"cerebro-1"}');
  assert.equal(buena.ok, true);
  assert.deepEqual(buena.foto, { esquema: 'cerebro-1' });
});

test('apoyo: el validador simulado solo da codigos de la lista y nunca lleva texto de la entrada', () => {
  const entradas = [
    undefined, null, 5, {}, '', '{', 'no json con secreto-12345', '[]', '{"esquema":"otro"}',
    '{"esquema":"cerebro-1","x":"é"}', 'x'.repeat(70_000),
  ];
  for (const e of entradas) {
    const r = validarFoto(e);
    assert.equal(r.ok, false, `entrada ${String(e).slice(0, 10)}`);
    assert.ok(CODIGOS.includes(r.codigo), `codigo ${r.codigo}`);
    assert.deepEqual(Object.keys(r).sort(), ['codigo', 'ok']);
  }
});

test('apoyo: CODIGOS es la lista del contrato entre frentes', () => {
  assert.deepEqual([...CODIGOS], ['TAMANO', 'NO_ASCII', 'JSON', 'DUPLICADA', 'ESQUEMA', 'CAMPO', 'TIPO', 'LISTA', 'FORMATO', 'RANGO', 'CONDICION', 'COHERENCIA']);
});
