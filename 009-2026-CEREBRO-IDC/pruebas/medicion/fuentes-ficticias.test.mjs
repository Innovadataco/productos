// Generador de fuentes ficticias de la medicion: estructura, tamanos con parametros pequenos, todo inventado,
// sin rutas reales, y que el recolector REAL las lea de punta a punta (principal.mjs sale con 0 y entrega foto.json).
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { OPCIONES, leerConfig } from '../../recolector/config.mjs';
import { crearFuentes, abrirFuentes, escenario } from '../../scripts/medicion/fuentes-ficticias.mjs';
import { crearTemporal, borrar } from '../recolector/apoyo/temporal.mjs';
import { entorno } from '../recolector/apoyo/repo-git.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const PRINCIPAL = path.resolve(AQUI, '../../recolector/principal.mjs');
const KIB = 1024;
const PEQUENO = { transcripciones: 4, bytesPorTranscripcion: 24 * KIB, commits: 14, commitsBandeja: 5, commitsRepos: 4 };

const creados = [];
after(async () => { for (const d of creados) await borrar(d); });

async function nueva(parametros = PEQUENO) {
  const raiz = await crearTemporal('medicion-ficticia-');
  creados.push(raiz);
  return { raiz, fuentes: crearFuentes({ raiz, ...parametros }) };
}
const git = (repo, ...args) => execFileSync('git', args, { cwd: repo, env: entorno(0), encoding: 'utf8' }).trim();

test('crearFuentes: devuelve las 9 rutas de fuentes dentro de la raiz, y la raiz esta bajo el temporal del sistema', async () => {
  const { raiz, fuentes } = await nueva();
  const esperadas = ['odin', 'bandeja', 'sesionesLog', 'proyectos', 'vigia', 'repoCodigo', 'repoGestion', 'ejecutables', 'plistWeb'];
  assert.deepEqual(Object.keys(fuentes.config).sort(), [...esperadas].sort());
  for (const clave of esperadas) {
    assert.ok(fuentes.config[clave].startsWith(`${raiz}${path.sep}`), clave);
    assert.ok(fs.existsSync(fuentes.config[clave]), clave);
  }
  assert.ok(raiz.startsWith(fs.realpathSync(os.tmpdir())));
  assert.equal(fuentes.config.bandeja, path.join(fuentes.config.odin, 'BANDEJA.md'));
});

test('crearFuentes: las opciones de CLI son las de residente.mjs/principal.mjs y las acepta leerConfig', async () => {
  const { raiz, fuentes } = await nueva();
  const esc = escenario(fuentes, 'prueba');
  assert.deepEqual(esc.argv.filter((_, i) => i % 2 === 0), OPCIONES);
  assert.equal(leerConfig(esc.argv).ok, true);
  assert.equal(esc.estado, path.join(raiz, 'escenarios', 'prueba', 'estado'));
  assert.equal(fs.statSync(esc.estado).mode & 0o777, 0o700);
  assert.equal(fs.statSync(esc.entrega).mode & 0o022, 0);
  assert.equal(fuentes.opciones['--odin'], fuentes.config.odin);
  assert.equal('--estado' in fuentes.opciones, false);
  assert.throws(() => escenario(fuentes, '../fuera'));
  assert.throws(() => escenario(fuentes, ''));
});

test('crearFuentes: transcripciones jsonl con el tamano pedido, mtime reciente y lineas validas del formato del recolector', async () => {
  const { fuentes } = await nueva();
  assert.equal(fuentes.transcripciones.length, PEQUENO.transcripciones);
  const ids = new Set();
  for (const archivo of fuentes.transcripciones) {
    const st = fs.statSync(archivo);
    assert.ok(st.size <= PEQUENO.bytesPorTranscripcion && st.size >= PEQUENO.bytesPorTranscripcion * 0.8, `tamano ${st.size}`);
    assert.ok(Date.now() - st.mtimeMs < 60 * 60 * 1000, 'mtime reciente');
    const texto = fs.readFileSync(archivo, 'utf8');
    assert.ok(texto.endsWith('\n'));
    const lineas = texto.split('\n').filter((l) => l !== '');
    for (const l of lineas) {
      const o = JSON.parse(l);
      assert.ok(['user', 'assistant'].includes(o.type));
      assert.match(o.sessionId, /^[A-Za-z0-9_-]{1,64}$/);
      assert.match(o.timestamp, /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?Z$/);
      assert.ok(Date.parse(o.timestamp) <= Date.now());
      assert.ok(Date.parse(o.timestamp) > Date.now() - 24 * 60 * 60 * 1000);
    }
    ids.add(JSON.parse(lineas[0]).sessionId);
  }
  assert.equal(ids.size, PEQUENO.transcripciones, 'una sesion distinta por transcripcion');
});

test('crearFuentes: sesiones.log con lineas ROL validas, y un rol de la lista cerrada por cada sesion con rol', async () => {
  const { fuentes } = await nueva();
  const lineas = fs.readFileSync(fuentes.config.sesionesLog, 'utf8').split('\n').filter((l) => l !== '');
  assert.ok(lineas.length >= 1);
  for (const l of lineas) assert.match(l, /^[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}:[0-9]{2} ROL [A-Za-z0-9_-]{1,64} [a-z_]{1,32}$/);
});

test('crearFuentes: ODIN es un repo git con BANDEJA.md abierta y los commits pedidos de las ultimas 24 h; los otros dos repos tambien', async () => {
  const { fuentes } = await nueva();
  const { odin, repoCodigo, repoGestion } = fuentes.config;
  const ahora = Math.floor(Date.now() / 1000);
  const horas = git(odin, 'log', '--format=%ct').split('\n').map(Number);
  assert.equal(horas.length, PEQUENO.commits + 1, 'los pedidos mas el commit base');
  assert.equal(horas.filter((h) => h > ahora - 24 * 60 * 60).length, PEQUENO.commits);
  assert.equal(Number(git(odin, 'log', '--format=%H', '--', 'BANDEJA.md').split('\n').length), PEQUENO.commitsBandeja + 1);
  assert.match(fs.readFileSync(fuentes.config.bandeja, 'utf8'), /^- \[ \] \*\*Para /m);
  assert.equal(git(odin, 'status', '--porcelain'), '', 'el arbol de trabajo coincide con el ultimo commit');
  assert.equal(git(odin, 'rev-parse', 'origin/main'), git(odin, 'rev-parse', 'HEAD'));
  for (const repo of [repoCodigo, repoGestion]) {
    assert.equal(Number(git(repo, 'rev-list', '--count', 'HEAD')), PEQUENO.commitsRepos + 1);
    assert.equal(git(repo, 'rev-parse', 'origin/main'), git(repo, 'rev-parse', 'HEAD'));
    assert.equal(git(repo, 'status', '--porcelain'), '');
  }
  assert.ok(fs.existsSync(path.join(repoCodigo, '.git')) && !fs.existsSync(path.join(repoCodigo, '.git', 'hooks', 'pre-commit')));
});

test('crearFuentes: vigia con los cuatro archivos, carpeta de ejecutables y un plist ficticio', async () => {
  const { fuentes } = await nueva();
  for (const n of ['PI', 'BI', 'piweb', 'Inversiones']) assert.match(fs.readFileSync(path.join(fuentes.config.vigia, n), 'utf8'), /^[0-9]{1,3}\n$/);
  assert.ok(fs.statSync(fuentes.config.ejecutables).isDirectory());
  const plist = fs.readFileSync(fuentes.config.plistWeb, 'utf8');
  assert.match(plist, /<plist version="1.0">/);
  assert.match(plist, /inventado/);
});

test('crearFuentes: todo es inventado, sin rutas ni nombres reales del equipo en los archivos de texto pequenos', async () => {
  const { raiz } = await nueva();
  const usuario = os.userInfo().username;
  const prohibidas = [os.homedir(), '/.claude', 'ODIN', ...(usuario.length >= 4 ? [usuario] : [])];
  let revisados = 0;
  const revisar = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === '.git' || e.name === 'manifiesto.json') continue;
      const ruta = path.join(dir, e.name);
      if (e.isDirectory()) revisar(ruta);
      else if (fs.statSync(ruta).size < 64 * KIB) {
        revisados += 1;
        const texto = fs.readFileSync(ruta, 'utf8');
        for (const p of prohibidas) assert.equal(texto.includes(p), false, `${e.name} lleva un dato real`);
      }
    }
  };
  revisar(raiz);
  assert.ok(revisados >= 8, `se revisaron ${revisados} archivos`);
});

test('crearFuentes: abrirFuentes(raiz) reconstruye las mismas fuentes desde el manifiesto', async () => {
  const { raiz, fuentes } = await nueva();
  const otra = abrirFuentes(raiz);
  assert.deepEqual(otra.config, fuentes.config);
  assert.deepEqual(otra.transcripciones, fuentes.transcripciones);
  assert.throws(() => abrirFuentes(path.join(raiz, 'no-existe')));
});

test('crearFuentes: rechaza parametros invalidos y una raiz que no existe, diciendo cual', async () => {
  const raiz = await crearTemporal('medicion-ficticia-');
  creados.push(raiz);
  assert.throws(() => crearFuentes({ raiz: path.join(raiz, 'no-existe'), ...PEQUENO }), /raiz/);
  assert.throws(() => crearFuentes({ raiz: 'relativa', ...PEQUENO }), /raiz/);
  assert.throws(() => crearFuentes({ raiz, ...PEQUENO, transcripciones: 0 }), /transcripciones/);
  assert.throws(() => crearFuentes({ raiz, ...PEQUENO, commitsBandeja: PEQUENO.commits + 1 }), /commitsBandeja/);
});

test('crearFuentes: el recolector real las lee (principal.mjs sale con 0 y entrega foto.json con modo 600)', async () => {
  const { fuentes } = await nueva();
  const esc = escenario(fuentes, 'humo');
  const r = spawnSync(process.execPath, [PRINCIPAL, ...esc.argv], { env: { PATH: process.env.PATH, HOME: path.dirname(esc.estado) }, encoding: 'utf8', timeout: 30 * 1000 });
  assert.equal(r.status, 0, `salida ${r.status}, stderr ${r.stderr.slice(0, 200)}`);
  assert.equal(fs.statSync(path.join(esc.entrega, 'foto.json')).mode & 0o777, 0o600);
  assert.ok(fs.existsSync(path.join(esc.estado, 'sesiones.json')));
});
