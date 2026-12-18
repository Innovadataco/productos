// El «script de cambios» de la medicion: aplicarCambio (una linea inventada a una transcripcion, la BANDEJA, un commit)
// y su modo de linea de comandos con las tasas configurables. Siempre sobre fuentes ficticias en un temporal.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { crearFuentes, aplicarCambio } from '../../scripts/medicion/fuentes-ficticias.mjs';
import { parsearAbiertos } from '../../recolector/bandeja.mjs';
import { SEGUNDO_MS } from '../../recolector/constantes.mjs';
import { leerLinea } from '../../recolector/transcripcion.mjs';
import { crearTemporal, borrar } from '../recolector/apoyo/temporal.mjs';
import { entorno } from '../recolector/apoyo/repo-git.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const PROGRAMA = path.resolve(AQUI, '../../scripts/medicion/fuentes-ficticias.mjs');
const KIB = 1024;
const PEQUENO = { transcripciones: 3, bytesPorTranscripcion: 8 * KIB, commits: 8, commitsBandeja: 3, commitsRepos: 3 };

const creados = [];
after(async () => { for (const d of creados) await borrar(d); });

async function nueva() {
  const raiz = await crearTemporal('medicion-cambios-');
  creados.push(raiz);
  return { raiz, fuentes: crearFuentes({ raiz, ...PEQUENO }) };
}
const git = (repo, ...args) => execFileSync('git', args, { cwd: repo, env: entorno(0), encoding: 'utf8' }).trim();
const cuenta = (repo) => Number(git(repo, 'rev-list', '--count', 'HEAD'));
const dormir = (ms) => new Promise((r) => { setTimeout(r, ms); });

test('aplicarCambio transcripcion: anade UNA linea valida, reciente, a la transcripcion pedida y solo a esa', async () => {
  const { fuentes } = await nueva();
  const antes = fuentes.transcripciones.map((t) => fs.statSync(t).size);
  const r = aplicarCambio({ fuentes, tipo: 'transcripcion', indice: 1 });
  assert.equal(r.tipo, 'transcripcion');
  const despues = fuentes.transcripciones.map((t) => fs.statSync(t).size);
  assert.equal(despues[0], antes[0]);
  assert.equal(despues[2], antes[2]);
  assert.ok(despues[1] > antes[1]);
  const lineas = fs.readFileSync(fuentes.transcripciones[1], 'utf8').split('\n').filter((l) => l !== '');
  const ultima = lineas.at(-1);
  assert.ok(fs.readFileSync(fuentes.transcripciones[1], 'utf8').endsWith('\n'));
  const leida = leerLinea(ultima, Date.now());
  assert.notEqual(leida, null, 'la linea la lee el recolector');
  assert.ok(Date.now() - leida.ms < 5 * 1000);
  assert.ok(Date.now() - fs.statSync(fuentes.transcripciones[1]).mtimeMs < 5 * 1000);
});

test('aplicarCambio transcripcion: con `texto` la marca va tal cual en la linea; el indice se acota y uno invalido falla', async () => {
  const { fuentes } = await nueva();
  aplicarCambio({ fuentes, tipo: 'transcripcion', indice: 0, texto: 'marca inventada alfa' });
  assert.ok(fs.readFileSync(fuentes.transcripciones[0], 'utf8').trimEnd().endsWith('}'));
  assert.ok(fs.readFileSync(fuentes.transcripciones[0], 'utf8').includes('marca inventada alfa'));
  assert.throws(() => aplicarCambio({ fuentes, tipo: 'transcripcion', indice: 99 }), /indice/);
  assert.throws(() => aplicarCambio({ fuentes, tipo: 'transcripcion', indice: -1 }), /indice/);
});

test('aplicarCambio mensaje: anade un SendMessage y la marca como ultima frase del agente (el texto del SendMessage ya no sale del recolector)', async () => {
  const { fuentes } = await nueva();
  aplicarCambio({ fuentes, tipo: 'mensaje', indice: 2, texto: 'marca inventada beta' });
  const ultima = fs.readFileSync(fuentes.transcripciones[2], 'utf8').trimEnd().split('\n').at(-1);
  const leida = leerLinea(ultima, Date.now());
  assert.equal(leida.mensajes.length, 1);
  assert.equal(leida.mensajes[0].texto, 'marca inventada beta');
  assert.equal(leida.mensajes[0].entrante, false);
  assert.equal(leida.accion, 'marca inventada beta', 'la marca llega a la foto por la ultima frase del agente');
  assert.throws(() => aplicarCambio({ fuentes, tipo: 'mensaje', indice: 2 }), /texto/);
});

test('aplicarCambio bandeja: la BANDEJA gana un item abierto que el recolector parsea, y queda sin commitear', async () => {
  const { fuentes } = await nueva();
  const antes = parsearAbiertos(fs.readFileSync(fuentes.config.bandeja, 'utf8')).length;
  const commits = cuenta(fuentes.config.odin);
  aplicarCambio({ fuentes, tipo: 'bandeja' });
  aplicarCambio({ fuentes, tipo: 'bandeja' });
  assert.equal(parsearAbiertos(fs.readFileSync(fuentes.config.bandeja, 'utf8')).length, antes + 2);
  assert.equal(cuenta(fuentes.config.odin), commits);
  assert.match(git(fuentes.config.odin, 'status', '--porcelain'), /BANDEJA\.md/);
});

test('aplicarCambio commit: rota entre los tres repos, cada uno gana un commit y su origin/main avanza', async () => {
  const { fuentes } = await nueva();
  const repos = [fuentes.config.repoCodigo, fuentes.config.repoGestion, fuentes.config.odin];
  const antes = repos.map(cuenta);
  for (let i = 0; i < 3; i += 1) aplicarCambio({ fuentes, tipo: 'commit' });
  assert.deepEqual(repos.map(cuenta), antes.map((n) => n + 1));
  for (const repo of repos) assert.equal(git(repo, 'rev-parse', 'origin/main'), git(repo, 'rev-parse', 'HEAD'));
  assert.ok(Date.now() / 1000 - Number(git(fuentes.config.repoCodigo, 'log', '-1', '--format=%ct')) < 30);
  assert.equal(git(fuentes.config.repoCodigo, 'status', '--porcelain'), '');
});

test('aplicarCambio: un tipo desconocido o fuentes ausentes fallan con un mensaje fijo', async () => {
  const { fuentes } = await nueva();
  assert.throws(() => aplicarCambio({ fuentes, tipo: 'borrar-todo' }), /tipo/);
  assert.throws(() => aplicarCambio({ fuentes: null, tipo: 'bandeja' }), /fuentes/);
});

/** Corre el modo `cambios` en un hijo propio, lo deja `ms` y lo apaga por su manejador (su PID). */
async function conCambios(fuentes, opciones, ms) {
  const hijo = spawn(process.execPath, [PROGRAMA, 'cambios', '--raiz', fuentes.raiz, ...opciones], { stdio: ['ignore', 'ignore', 'pipe'] });
  const cerrado = new Promise((resolver) => { hijo.on('close', (codigo, senal) => resolver({ codigo, senal })); });
  try {
    await dormir(ms);
  } finally {
    if (hijo.exitCode === null && hijo.signalCode === null) hijo.kill('SIGTERM');
  }
  return cerrado;
}

test('modo cambios: una linea por transcripcion cada tick, a la tasa pedida; SIGTERM sale con 0', async () => {
  const { fuentes } = await nueva();
  const antes = fuentes.transcripciones.map((t) => fs.readFileSync(t, 'utf8').split('\n').length);
  const salida = await conCambios(fuentes, ['--transcripcion-cada-s', '0.2', '--bandeja-cada-s', '0', '--commit-cada-s', '0'], 1.5 * SEGUNDO_MS);
  assert.deepEqual(salida, { codigo: 0, senal: null });
  const nuevas = fuentes.transcripciones.map((t, i) => fs.readFileSync(t, 'utf8').split('\n').length - antes[i]);
  assert.ok(nuevas.every((n) => n >= 3 && n <= 10), `lineas nuevas por transcripcion: ${nuevas.join(',')}`);
  assert.ok(Math.max(...nuevas) - Math.min(...nuevas) <= 1, 'todas las transcripciones reciben lo mismo');
});

test('modo cambios: la BANDEJA y los commits siguen sus propias tasas, y 0 apaga una tasa', async () => {
  const { fuentes } = await nueva();
  const commits = cuenta(fuentes.config.repoCodigo) + cuenta(fuentes.config.repoGestion) + cuenta(fuentes.config.odin);
  const tamanos = fuentes.transcripciones.map((t) => fs.statSync(t).size);
  const items = parsearAbiertos(fs.readFileSync(fuentes.config.bandeja, 'utf8')).length;
  await conCambios(fuentes, ['--transcripcion-cada-s', '0', '--bandeja-cada-s', '0.3', '--commit-cada-s', '0.5'], 1.8 * SEGUNDO_MS);
  assert.deepEqual(fuentes.transcripciones.map((t) => fs.statSync(t).size), tamanos, 'tasa 0: no hay lineas');
  assert.ok(parsearAbiertos(fs.readFileSync(fuentes.config.bandeja, 'utf8')).length >= items + 3);
  const nuevos = cuenta(fuentes.config.repoCodigo) + cuenta(fuentes.config.repoGestion) + cuenta(fuentes.config.odin) - commits;
  assert.ok(nuevos >= 2 && nuevos <= 6, `commits nuevos ${nuevos}`);
});

test('modo cambios: --duracion-s termina solo con 0; una opcion invalida sale con 2 sin tocar nada', async () => {
  const { fuentes } = await nueva();
  const tamanos = fuentes.transcripciones.map((t) => fs.statSync(t).size);
  const solo = await conCambios(fuentes, ['--transcripcion-cada-s', '0.1', '--bandeja-cada-s', '0', '--commit-cada-s', '0', '--duracion-s', '0.4'], 2.5 * SEGUNDO_MS);
  assert.deepEqual(solo, { codigo: 0, senal: null });
  assert.ok(fs.statSync(fuentes.transcripciones[0]).size > tamanos[0]);
  const mala = await conCambios(fuentes, ['--transcripcion-cada-s', 'mucho'], 800);
  assert.equal(mala.codigo, 2);
});
