// Integracion del residente: el programa real en un proceso hijo, con fuentes INVENTADAS en un temporal.
// Cada hijo se guarda por su manejador (su PID) y se apaga por el: nunca por nombre.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { OPCIONES, SALIDAS } from '../../recolector/config.mjs';
import { huellaDeFoto } from '../../recolector/contenido.mjs';
import { AVISO_SIN_NOMBRE } from '../../recolector/nombre-dueno.mjs';
import { SEGUNDO_MS } from '../../recolector/constantes.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { montarEscenario } from './apoyo/escenario.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RESIDENTE = path.resolve(AQUI, '../../recolector/residente.mjs');
const SCRIPT = path.resolve(AQUI, '../../scripts/recolectar.sh');
const PRIMERA_FOTO_MAX_MS = 15 * SEGUNDO_MS;
const CAMBIO_MAX_MS = 5 * SEGUNDO_MS;
const SALIDA_MAX_MS = 10 * SEGUNDO_MS;
// La corrida renueva foto.json y despues monitor.json: se espera a que termine la segunda antes de mirar la carpeta.
const ESPERA_MONITOR_MAX_MS = 3 * SEGUNDO_MS;
const MARCA = 'Cambio inventado de la prueba';
const ITEM = `\n- [ ] **Para Líder de Fábrica · 2027-01-15 10:00** · ${MARCA}\n`;
const NOMBRE_OPCION = {
  '--odin': 'odin', '--bandeja': 'bandeja', '--sesiones-log': 'sesionesLog', '--proyectos': 'proyectos', '--vigia': 'vigia',
  '--repo-codigo': 'repoCodigo', '--repo-gestion': 'repoGestion', '--estado': 'estado', '--entrega': 'entrega',
  '--ejecutables': 'ejecutables', '--plist-web': 'plistWeb',
};
const argvDe = (config) => OPCIONES.flatMap((o) => [o, config[NOMBRE_OPCION[o]]]);

const lanzados = new Set();
after(() => { for (const h of lanzados) if (h.exitCode === null && h.signalCode === null) h.kill('SIGKILL'); });

/** Lanza el residente. Devuelve el manejador, lo que va escribiendo en stderr y la promesa de su salida. */
function lanzar(d, argv) {
  const hijo = spawn(process.execPath, [RESIDENTE, ...argv], { env: { PATH: process.env.PATH, HOME: d }, stdio: ['ignore', 'ignore', 'pipe'] });
  lanzados.add(hijo);
  const lineas = { texto: '' };
  hijo.stderr.on('data', (t) => { lineas.texto += t; });
  const salida = new Promise((resolver) => { hijo.on('close', (codigo, senal) => resolver({ codigo, senal })); });
  return { hijo, salida, stderr: () => lineas.texto };
}

const dormir = (ms) => new Promise((r) => { setTimeout(r, ms); });

async function hasta(cond, limiteMs) {
  const fin = Date.now() + limiteMs;
  while (!cond() && Date.now() < fin) await dormir(25);
  return cond();
}

/** La salida del hijo, o `{codigo: 'TOPE'}` si pasa `SALIDA_MAX_MS` (el reloj se apaga al terminar). */
async function conTope(salida) {
  let reloj;
  const tope = new Promise((resolver) => { reloj = setTimeout(() => resolver({ codigo: 'TOPE', senal: null }), SALIDA_MAX_MS); });
  return Promise.race([salida, tope]).finally(() => clearTimeout(reloj));
}

/** Apaga el hijo con SIGTERM y espera su salida (con tope). */
function apagar(r) {
  r.hijo.kill('SIGTERM');
  return conTope(r.salida);
}

const leerFoto = (ruta) => fs.readFileSync(ruta);

test('integracion: arranca, entrega foto.json (600) y un cambio en la BANDEJA ficticia la renueva en menos de 5 s', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d, { ahoraMs: Date.now() });
    const foto = path.join(esc.rutas.entrega, 'foto.json');
    const r = lanzar(d, argvDe(esc.config));
    try {
      assert.equal(await hasta(() => fs.existsSync(foto), PRIMERA_FOTO_MAX_MS), true, `primera foto (stderr: ${r.stderr()})`);
      assert.equal(fs.statSync(foto).mode & 0o777, 0o600);
      const primera = leerFoto(foto);
      assert.equal(primera.toString('utf8').includes(MARCA), false);
      await dormir(SEGUNDO_MS);
      const t0 = Date.now();
      fs.appendFileSync(esc.config.bandeja, ITEM);
      // el texto del item ya no sale: el cambio se reconoce por el conteo de la BANDEJA (y la marca no debe aparecer jamas)
      const abiertos = (b) => JSON.parse(b.toString('utf8')).cabecera.bandeja_abiertos;
      assert.equal(await hasta(() => abiertos(leerFoto(foto)) > abiertos(primera), CAMBIO_MAX_MS), true, 'la foto nueva llega en menos de 5 s');
      assert.equal(leerFoto(foto).toString('utf8').includes(MARCA), false, 'el texto del item no sale');
      assert.ok(Date.now() - t0 < CAMBIO_MAX_MS);
      const nueva = leerFoto(foto);
      assert.notEqual(huellaDeFoto(nueva).valor, huellaDeFoto(primera).valor);
      assert.equal(fs.statSync(foto).mode & 0o777, 0o600);
      const monitor = path.join(esc.rutas.entrega, 'monitor.json');
      const corridaTerminada = () => !fs.readdirSync(esc.rutas.entrega).some((n) => n.includes('.tmp-')) && fs.statSync(monitor).mtimeMs >= t0;
      assert.equal(await hasta(corridaTerminada, ESPERA_MONITOR_MAX_MS), true, 'la corrida renovo monitor.json y no dejo temporales');
      assert.deepEqual(fs.readdirSync(esc.rutas.entrega).sort(), ['foto.json', 'monitor.json'], 'solo foto.json y monitor.json: ningun temporal');
      const salida = await apagar(r);
      assert.deepEqual(salida, { codigo: 0, senal: null });
      assert.equal(fs.existsSync(path.join(esc.rutas.estado, 'recolector.candado')), false, 'candado liberado');
      assert.deepEqual(fs.readdirSync(esc.rutas.entrega).sort(), ['foto.json', 'monitor.json']);
      for (const linea of r.stderr().split('\n').filter((l) => l !== '')) {
        assert.equal(linea.includes(d) || linea.includes(MARCA), false, 'el log no lleva rutas ni valores');
      }
    } finally {
      if (r.hijo.exitCode === null && r.hijo.signalCode === null) r.hijo.kill('SIGKILL');
    }
  });
});

test('integracion: con el residente vivo, recolectar.sh REAL sale con 2 sin escribir y foto.json queda igual', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d, { ahoraMs: Date.now() });
    const foto = path.join(esc.rutas.entrega, 'foto.json');
    const r = lanzar(d, argvDe(esc.config));
    try {
      assert.equal(await hasta(() => fs.existsSync(foto), PRIMERA_FOTO_MAX_MS), true, `primera foto (stderr: ${r.stderr()})`);
      const antes = leerFoto(foto);
      const mtime = fs.statSync(foto).mtimeMs;
      const resultado = await new Promise((resolver) => {
        const env = { PATH: process.env.PATH, HOME: d, CEREBRO_NODE: process.execPath };
        const h = execFile('/bin/bash', [SCRIPT, ...argvDe(esc.config)], { env }, (err, stdout) => resolver({ codigo: err ? err.code : 0, stdout }));
        h.stdin.end();
      });
      assert.deepEqual(resultado, { codigo: 2, stdout: '' });
      assert.deepEqual(leerFoto(foto), antes);
      assert.equal(fs.statSync(foto).mtimeMs, mtime);
      assert.deepEqual(await apagar(r), { codigo: 0, senal: null });
    } finally {
      if (r.hijo.exitCode === null && r.hijo.signalCode === null) r.hijo.kill('SIGKILL');
    }
  });
});

test('integracion: con un recolectar.sh vivo ESPERA sin salir, y al soltarse el candado toma y entrega', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d, { ahoraMs: Date.now() });
    const foto = path.join(esc.rutas.entrega, 'foto.json');
    const candado = path.join(esc.rutas.estado, 'recolector.candado');
    fs.mkdirSync(candado);
    fs.writeFileSync(path.join(candado, 'pid'), `${process.pid}\n`);
    const r = lanzar(d, argvDe(esc.config));
    try {
      await dormir(2 * SEGUNDO_MS);
      assert.equal(r.hijo.exitCode, null, 'sigue vivo, esperando');
      assert.equal(fs.existsSync(foto), false, 'no escribe mientras el candado es de otro');
      assert.equal(fs.readFileSync(path.join(candado, 'pid'), 'utf8').trim(), String(process.pid));
      fs.rmSync(candado, { recursive: true });
      assert.equal(await hasta(() => fs.existsSync(foto), PRIMERA_FOTO_MAX_MS), true, `entrega al soltarse (stderr: ${r.stderr()})`);
      assert.equal(fs.readFileSync(path.join(candado, 'pid'), 'utf8').trim(), String(r.hijo.pid), 'el candado es del residente');
      assert.deepEqual(await apagar(r), { codigo: 0, senal: null });
      assert.equal(fs.existsSync(candado), false);
    } finally {
      if (r.hijo.exitCode === null && r.hijo.signalCode === null) r.hijo.kill('SIGKILL');
    }
  });
});

test('integracion: SIGTERM mientras espera el candado de otro sale con 0 y no lo borra', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d, { ahoraMs: Date.now() });
    const candado = path.join(esc.rutas.estado, 'recolector.candado');
    fs.mkdirSync(candado);
    fs.writeFileSync(path.join(candado, 'pid'), `${process.pid}\n`);
    const r = lanzar(d, argvDe(esc.config));
    try {
      await dormir(SEGUNDO_MS);
      assert.deepEqual(await apagar(r), { codigo: 0, senal: null });
      assert.equal(fs.readFileSync(path.join(candado, 'pid'), 'utf8').trim(), String(process.pid));
      assert.deepEqual(fs.readdirSync(esc.rutas.entrega), []);
    } finally {
      if (r.hijo.exitCode === null && r.hijo.signalCode === null) r.hijo.kill('SIGKILL');
    }
  });
});

test('integracion: sin opciones o con una opcion de mas sale con 20, y con una carpeta de estado inexistente tambien', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d, { ahoraMs: Date.now() });
    // Con la configuracion invalida no se escribe nada; con una valida (aunque la carpeta de estado no exista) solo el aviso fijo de «sin --nombre-dueno».
    const casos = [[[], ''], [['--odin', esc.config.odin], ''], [[...argvDe(esc.config), '--otra', '/x'], ''],
      [argvDe({ ...esc.config, estado: path.join(d, 'no-existe') }), `${AVISO_SIN_NOMBRE}\n`]];
    for (const [argv, stderr] of casos) {
      const r = lanzar(d, argv);
      const { codigo } = await conTope(r.salida);
      if (r.hijo.exitCode === null && r.hijo.signalCode === null) r.hijo.kill('SIGKILL');
      assert.equal(codigo, SALIDAS.CONFIG, JSON.stringify(argv.slice(0, 2)));
      assert.equal(r.stderr(), stderr);
    }
    assert.deepEqual(fs.readdirSync(esc.rutas.entrega), []);
  });
});
