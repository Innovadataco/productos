import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DESTINO, SALIDAS } from '../../recolector/config.mjs';
import { horaBogota } from '../../recolector/tiempo.mjs';
import { MINUTO_MS } from '../../recolector/constantes.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { escribirEjecutable } from './apoyo/falsos.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.resolve(AQUI, '../../scripts/recolectar.sh');
const PRINCIPAL = path.resolve(AQUI, '../../recolector/principal.mjs');
const BASH = '/bin/bash';
const DESTINO_CONFIG = SALIDAS.CONFIG;
const ESPERA_MAXIMA_ITER = 3 * 10 * 10;

/** Node falso: sale con FALSO_RC, registra sus argumentos y puede soltar ruido o esperar un archivo. */
const NODE_FALSO = [
  '#!/bin/sh',
  'if [ -n "${FALSO_PID:-}" ]; then printf \'%s\\n\' "$$" > "$FALSO_PID"; fi',
  'if [ -n "${FALSO_PISAR:-}" ]; then printf \'%s\\n\' 1 > "$FALSO_PISAR"; fi',
  'if [ -n "${FALSO_ARGS:-}" ]; then printf \'%s\\n\' "$@" >> "$FALSO_ARGS"; fi',
  'if [ -n "${FALSO_RUIDO:-}" ]; then printf \'%s\\n\' "$FALSO_RUIDO"; printf \'%s\\n\' "$FALSO_RUIDO" >&2; fi',
  'if [ -n "${FALSO_ESPERA:-}" ]; then n=0; while [ ! -e "$FALSO_ESPERA" ] && [ "$n" -lt ' + ESPERA_MAXIMA_ITER + ' ]; do sleep 0.1; n=$((n + 1)); done; fi',
  'exit "${FALSO_RC:-0}"',
  '',
].join('\n');

async function montar(d, { aviso } = {}) {
  const estado = path.join(d, 'estado');
  fs.mkdirSync(estado, { mode: 0o700 });
  const nodeFalso = path.join(d, 'node-falso');
  await escribirEjecutable(nodeFalso, NODE_FALSO);
  let rutaAviso;
  if (aviso !== undefined) {
    rutaAviso = path.join(d, 'aviso-falso');
    await escribirEjecutable(rutaAviso, aviso);
  }
  return { estado, nodeFalso, rutaAviso, args: path.join(d, 'args.txt'), mensaje: path.join(d, 'mensaje.txt') };
}

function correr(m, { rc = 0, extra = {}, argumentos } = {}) {
  const env = {
    PATH: process.env.PATH, CEREBRO_NODE: m.nodeFalso, FALSO_RC: String(rc), FALSO_ARGS: m.args, ...extra,
  };
  if (m.rutaAviso) env.CEREBRO_AVISO = m.rutaAviso;
  const args = argumentos ?? ['--estado', m.estado, '--odin', '/x'];
  return new Promise((resolver) => {
    const hijo = execFile(BASH, [SCRIPT, ...args], { env }, (err, stdout, stderr) => {
      resolver({ codigo: err ? err.code : 0, stdout, stderr });
    });
    hijo.stdin.end();
  });
}

const plantilla = (paso, codigo) => new RegExp(`^Cerebro IDC · foto de las ([0-9]{2}:[0-9]{2}) no entregada · paso ${paso} · ${codigo}\\n$`);

function horaValida(hora) {
  const ahora = Date.now();
  return [ahora, ahora - MINUTO_MS, ahora + MINUTO_MS].map(horaBogota).includes(hora);
}

test('sh: el script es bash 3.2 valido y no usa nada de bash 4', () => {
  execFileSync(BASH, ['-n', SCRIPT]);
  const texto = fs.readFileSync(SCRIPT, 'utf8');
  for (const prohibido of [/mapfile/, /readarray/, /declare -A/, /\$\{[A-Za-z_]+(,,|\^\^)\}/, /&>>/, /\|&/, /coproc/]) {
    assert.equal(prohibido.test(texto), false, String(prohibido));
  }
  assert.ok(texto.startsWith('#!/bin/bash\n'));
  assert.equal(fs.statSync(SCRIPT).mode & 0o111, 0o111);
});

test('criterio 4: con esquema (31) y entrega (51) el mensaje es solo la plantilla fija', async () => {
  for (const [rc, paso, codigo] of [[31, 2, 'ESQUEMA'], [51, 4, 'ENTREGA']]) {
    await conTemporal(async (d) => {
      const m = await montar(d);
      const r = await correr(m, { rc, extra: { FALSO_RUIDO: 'valor-secreto-777 de la foto /ruta/real' } });
      assert.equal(r.codigo, rc);
      assert.match(r.stdout, plantilla(paso, codigo));
      assert.ok(horaValida(plantilla(paso, codigo).exec(r.stdout)[1]));
      assert.equal(r.stderr, '');
      assert.equal(`${r.stdout}${r.stderr}`.includes('secreto'), false);
    });
  }
});

test('sh: los detectores salieron del flujo: 41, 42 y 63 ya no tienen paso propio (paso 0 · CAIDA) y el script no los nombra', async () => {
  for (const rc of [41, 42, 63]) {
    await conTemporal(async (d) => {
      const m = await montar(d);
      const r = await correr(m, { rc });
      assert.match(r.stdout, plantilla(0, 'CAIDA'), String(rc));
    });
  }
  const texto = fs.readFileSync(SCRIPT, 'utf8');
  for (const prohibido of [/DETECTOR/, /--python/, /--detector/, /detectores/i]) assert.equal(prohibido.test(texto), false, String(prohibido));
});

test('criterio 4: una caida del recolector (codigo fuera de tabla, senal o node que no arranca) es "paso 0 · CAIDA"', async () => {
  for (const rc of [1, 2, 20, 99, 126, 127, 137, 139, 255, 65]) {
    await conTemporal(async (d) => {
      const m = await montar(d);
      const r = await correr(m, { rc });
      assert.match(r.stdout, plantilla(0, 'CAIDA'), String(rc));
      assert.equal(r.stderr, '');
    });
  }
  await conTemporal(async (d) => {
    const m = await montar(d);
    m.nodeFalso = path.join(d, 'no-existe');
    assert.match((await correr(m)).stdout, plantilla(0, 'CAIDA'));
  });
});

test('sh: cada codigo de salida de config.mjs da el paso y el codigo de DESTINO (una sola tabla de verdad)', async () => {
  for (const [salida, { paso, codigo }] of Object.entries(DESTINO)) {
    await conTemporal(async (d) => {
      const m = await montar(d);
      const r = await correr(m, { rc: Number(salida) });
      assert.match(r.stdout, plantilla(paso, codigo), salida);
      assert.equal(r.codigo, Number(salida));
    });
  }
});

test('sh: con salida 0 no avisa nada, ni a stdout ni al aviso', async () => {
  await conTemporal(async (d) => {
    const m = await montar(d, { aviso: `#!/bin/sh\nprintf '%s' "$1" > "${path.join(d, 'mensaje.txt')}"\n` });
    const r = await correr(m, { rc: 0, extra: { FALSO_RUIDO: 'ruido de node' } });
    assert.deepEqual({ codigo: r.codigo, stdout: r.stdout, stderr: r.stderr }, { codigo: 0, stdout: '', stderr: '' });
    assert.equal(fs.existsSync(m.mensaje), false);
  });
});

test('sh: con CEREBRO_AVISO el mensaje va a ese programa, solo la plantilla, y nada sale por stdout ni stderr', async () => {
  await conTemporal(async (d) => {
    const m = await montar(d, { aviso: `#!/bin/sh\nprintf '%s' "$1" > "${path.join(d, 'mensaje.txt')}"\necho ruido-del-aviso\necho ruido >&2\nexit 1\n` });
    const r = await correr(m, { rc: 32, extra: { FALSO_RUIDO: 'valor-secreto-777' } });
    assert.equal(r.codigo, 32);
    assert.deepEqual([r.stdout, r.stderr], ['', '']);
    const enviado = fs.readFileSync(m.mensaje, 'utf8');
    assert.match(`${enviado}\n`, plantilla(2, 'ESQUEMA'));
    assert.equal(enviado.includes('secreto'), false);
  });
});

test('sh: la hora de la plantilla es la de Bogota aunque TZ sea otra', async () => {
  await conTemporal(async (d) => {
    const m = await montar(d);
    const r = await correr(m, { rc: 31, extra: { TZ: 'Asia/Tokyo' } });
    assert.ok(horaValida(plantilla(2, 'ESQUEMA').exec(r.stdout)[1]));
  });
});

test('sh: pasa sus argumentos al recolector tal cual, despues de la ruta de principal.mjs', async () => {
  await conTemporal(async (d) => {
    const m = await montar(d);
    const argumentos = ['--estado', m.estado, '--odin', '/ruta con espacios/x', '--entrega', '/y'];
    await correr(m, { rc: 0, argumentos });
    const vistos = fs.readFileSync(m.args, 'utf8').trimEnd().split('\n');
    assert.equal(fs.realpathSync(vistos[0]), fs.realpathSync(PRINCIPAL));
    assert.deepEqual(vistos.slice(1), argumentos);
  });
});

test('sh: la salida de node va a /dev/null (un node muy hablador no llena nada ni se imprime)', async () => {
  await conTemporal(async (d) => {
    const m = await montar(d);
    const r = await correr(m, { rc: 0, extra: { FALSO_RUIDO: 'x'.repeat(1024 * 64) } });
    assert.deepEqual([r.codigo, r.stdout, r.stderr], [0, '', '']);
  });
});

test('sh: el candado se libera despues de una corrida buena y de una que falla', async () => {
  for (const rc of [0, 31, 1]) {
    await conTemporal(async (d) => {
      const m = await montar(d);
      await correr(m, { rc });
      assert.deepEqual(fs.readdirSync(m.estado), [], String(rc));
    });
  }
});

async function esperarArchivo(ruta) {
  for (let i = 0; i < ESPERA_MAXIMA_ITER; i += 1) {
    if (fs.existsSync(ruta)) return;
    await new Promise((r) => setTimeout(r, 2 * 3 * 7));
  }
  throw new Error('no aparecio el archivo');
}

test('sh: dos corridas a la vez: la segunda sale con 2, sin aviso y sin correr node', async () => {
  await conTemporal(async (d) => {
    const m = await montar(d);
    const espera = path.join(d, 'adelante');
    const primera = correr(m, { rc: 0, extra: { FALSO_ESPERA: espera } });
    await esperarArchivo(path.join(m.estado, 'recolector.candado', 'pid'));
    const segunda = await correr(m, { rc: 31 });
    assert.deepEqual([segunda.codigo, segunda.stdout, segunda.stderr], [2, '', '']);
    fs.writeFileSync(espera, '');
    const r1 = await primera;
    assert.deepEqual([r1.codigo, r1.stdout, r1.stderr], [0, '', '']);
    assert.equal(fs.readFileSync(m.args, 'utf8').trimEnd().split('\n').filter((l) => l === '--estado').length, 1);
    assert.deepEqual(fs.readdirSync(m.estado), []);
  });
});

test('sh: un candado de un proceso que sigue vivo no se toca (sale con 2)', async () => {
  await conTemporal(async (d) => {
    const m = await montar(d);
    const candado = path.join(m.estado, 'recolector.candado');
    fs.mkdirSync(candado);
    fs.writeFileSync(path.join(candado, 'pid'), `${process.pid}\n`);
    const r = await correr(m, { rc: 0 });
    assert.deepEqual([r.codigo, r.stdout, r.stderr], [2, '', '']);
    assert.equal(fs.existsSync(m.args), false);
    assert.ok(fs.existsSync(candado));
  });
});

test('sh: un candado de un PID muerto se recupera y la corrida sigue', async () => {
  await conTemporal(async (d) => {
    const m = await montar(d);
    const candado = path.join(m.estado, 'recolector.candado');
    fs.mkdirSync(candado);
    const muerto = execFileSync('/bin/sh', ['-c', 'echo $$']).toString().trim();
    fs.writeFileSync(path.join(candado, 'pid'), `${muerto}\n`);
    const r = await correr(m, { rc: 0 });
    assert.deepEqual([r.codigo, r.stdout, r.stderr], [0, '', '']);
    assert.equal(fs.existsSync(m.args), true);
    assert.equal(fs.existsSync(candado), false);
  });
});

test('sh: la plantilla solo esta escrita en este script (una sola vez)', () => {
  const texto = fs.readFileSync(SCRIPT, 'utf8');
  assert.equal(texto.split('foto de las').length - 1, 1);
});

// ---------- tope total, candado vencido y reclamo atomico (ronda 3, puntos 2, 3 y 11) ----------

/** Cifras del script (se leen del script, no se repiten aqui). */
function constanteDelScript(nombre) {
  const m = new RegExp(`^${nombre}=([0-9]+)$`, 'm').exec(fs.readFileSync(SCRIPT, 'utf8'));
  return m === null ? NaN : Number(m[1]);
}
const PERIODO_S = 5 * 60;
const TOPE_S = constanteDelScript('TOPE_SEGUNDOS');
const MARGEN_S = constanteDelScript('MARGEN_CANDADO_SEGUNDOS');
const VENCE_S = TOPE_S + MARGEN_S;

/** Deja un candado de `edadS` segundos de antiguedad con el pid dado. */
function candadoViejo(m, pid, edadS) {
  const candado = path.join(m.estado, 'recolector.candado');
  fs.mkdirSync(candado);
  fs.writeFileSync(path.join(candado, 'pid'), `${pid}\n`);
  const fecha = new Date(Date.now() - edadS * 1000);
  fs.utimesSync(path.join(candado, 'pid'), fecha, fecha);
  fs.utimesSync(candado, fecha, fecha);
  return candado;
}

const vivo = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

test('sh: el tope total es menor que el periodo de 5 minutos y el vencimiento del candado es mayor que el tope', () => {
  assert.ok(Number.isInteger(TOPE_S) && TOPE_S > 0, 'TOPE_SEGUNDOS');
  assert.ok(Number.isInteger(MARGEN_S) && MARGEN_S > 0, 'MARGEN_CANDADO_SEGUNDOS');
  assert.ok(TOPE_S < PERIODO_S);
  assert.ok(VENCE_S > TOPE_S);
  assert.deepEqual([TOPE_S, MARGEN_S, VENCE_S], [240, 60, 300]);
});

test('sh: un node colgado se mata por su PID al pasar el tope y se avisa "paso 0 · CAIDA"; el candado se libera', async () => {
  await conTemporal(async (d) => {
    const m = await montar(d);
    const pidArchivo = path.join(d, 'node.pid');
    const r = await correr(m, { rc: 0, extra: { CEREBRO_TOPE_SEGUNDOS: '2', FALSO_PID: pidArchivo, FALSO_ESPERA: path.join(d, 'nunca') } });
    assert.match(r.stdout, plantilla(0, 'CAIDA'));
    assert.notEqual(r.codigo, 0);
    const pid = Number(fs.readFileSync(pidArchivo, 'utf8'));
    assert.ok(pid > 1);
    assert.equal(vivo(pid), false, 'el node colgado sigue vivo');
    assert.deepEqual(fs.readdirSync(m.estado), []);
  });
});

test('sh: el tope por entorno solo puede acortarse; un valor ilegible, cero o mayor que el tope se ignora', async () => {
  await conTemporal(async (d) => {
    const m = await montar(d);
    for (const valor of ['abc', '0', '-5', '99999', '']) {
      const r = await correr(m, { rc: 0, extra: { CEREBRO_TOPE_SEGUNDOS: valor } });
      assert.deepEqual([r.codigo, r.stdout], [0, ''], valor);
    }
  });
});

test('sh: un node que termina antes del tope no se mata y su salida se respeta', async () => {
  await conTemporal(async (d) => {
    const m = await montar(d);
    const r = await correr(m, { rc: 31, extra: { CEREBRO_TOPE_SEGUNDOS: '30' } });
    assert.equal(r.codigo, 31);
    assert.match(r.stdout, plantilla(2, 'ESQUEMA'));
  });
});

test('sh: un candado de PID vivo ajeno pero mas viejo que el vencimiento (PID reutilizado) se recupera', async () => {
  await conTemporal(async (d) => {
    const m = await montar(d);
    candadoViejo(m, process.pid, VENCE_S + 30);
    const r = await correr(m, { rc: 0 });
    assert.deepEqual([r.codigo, r.stdout, r.stderr], [0, '', '']);
    assert.equal(fs.existsSync(m.args), true);
    assert.deepEqual(fs.readdirSync(m.estado), []);
  });
});

test('sh: un candado de PID vivo mas viejo que el tope pero menos que el vencimiento sigue ocupado', async () => {
  await conTemporal(async (d) => {
    const m = await montar(d);
    const candado = candadoViejo(m, process.pid, TOPE_S + Math.floor(MARGEN_S / 2));
    const r = await correr(m, { rc: 0 });
    assert.deepEqual([r.codigo, r.stdout, r.stderr], [2, '', '']);
    assert.equal(fs.existsSync(m.args), false);
    assert.ok(fs.existsSync(candado));
  });
});

test('sh: el candado vencido se retira por un rename a un nombre unico y no queda ningun resto', async () => {
  await conTemporal(async (d) => {
    const m = await montar(d);
    candadoViejo(m, process.pid, VENCE_S + 30);
    await correr(m, { rc: 0 });
    assert.deepEqual(fs.readdirSync(m.estado), []);
    const texto = fs.readFileSync(SCRIPT, 'utf8');
    assert.match(texto, /\bmv\b[^\n]*\$CANDADO/);
    assert.equal(/rm -rf "\$CANDADO"\s+2>\/dev\/null\n\s+mkdir/.test(texto), false, 'ya no se borra el candado en el sitio');
  });
});

test('sh: dos arranques sobre el mismo candado muerto: solo uno corre node, el otro sale con 2 sin aviso', async () => {
  for (let vuelta = 0; vuelta < 5; vuelta += 1) {
    await conTemporal(async (d) => {
      const m = await montar(d);
      const candado = path.join(m.estado, 'recolector.candado');
      fs.mkdirSync(candado);
      fs.writeFileSync(path.join(candado, 'pid'), `${execFileSync('/bin/sh', ['-c', 'echo $$']).toString().trim()}\n`);
      const espera = path.join(d, 'adelante');
      const a = correr(m, { rc: 0, extra: { FALSO_ESPERA: espera } });
      const b = correr(m, { rc: 0, extra: { FALSO_ESPERA: espera } });
      await new Promise((r) => setTimeout(r, 1500));
      fs.writeFileSync(espera, '');
      const [ra, rb] = await Promise.all([a, b]);
      const codigos = [ra.codigo, rb.codigo].sort();
      assert.deepEqual(codigos, [0, 2], `vuelta ${vuelta}`);
      assert.equal(fs.readFileSync(m.args, 'utf8').split('\n').filter((l) => l === '--estado').length, 1, `vuelta ${vuelta}`);
      assert.deepEqual([ra.stdout + rb.stdout, ra.stderr + rb.stderr], ['', '']);
    });
  }
});

test('sh: al salir solo borra el candado si el pid que contiene es el suyo', async () => {
  await conTemporal(async (d) => {
    const m = await montar(d);
    const candado = path.join(m.estado, 'recolector.candado');
    await correr(m, { rc: 0, extra: { FALSO_PISAR: path.join(candado, 'pid') } });
    assert.equal(fs.readFileSync(path.join(candado, 'pid'), 'utf8'), '1\n');
  });
});

// ---------- stat de BSD y de GNU (el CI corre en Ubuntu con bash 5) ----------

/** `stat` falso que se comporta como el de GNU o el de BSD, sin depender del `stat` del sistema. */
function statFalso(dir, variante) {
  const mtime = `process.stdout.write(String(Math.floor(require('fs').statSync(process.argv[1]).mtimeMs / 1000)))`;
  const lineas = ['#!/bin/sh'];
  if (variante === 'gnu') {
    lineas.push(`if [ "$1" = "-c" ] && [ "$2" = "%Y" ]; then exec "${process.execPath}" -e "${mtime}" "$3"; fi`);
    lineas.push('printf "?\\n"; exit 0');
  } else {
    lineas.push(`if [ "$1" = "-f" ] && [ "$2" = "%m" ]; then exec "${process.execPath}" -e "${mtime}" "$3"; fi`);
    lineas.push('echo "stat: illegal option" >&2; exit 1');
  }
  const carpeta = path.join(dir, `bin-${variante}`);
  fs.mkdirSync(carpeta);
  fs.writeFileSync(path.join(carpeta, 'stat'), `${lineas.join('\n')}\n`, { mode: 0o755 });
  return carpeta;
}

test('sh: la edad del candado se mide igual con el stat de GNU y con el de BSD (no depende de macOS)', async () => {
  for (const variante of ['gnu', 'bsd']) {
    await conTemporal(async (d) => {
      const m = await montar(d);
      const bin = statFalso(d, variante);
      candadoViejo(m, process.pid, VENCE_S + 30);
      const viejo = await correr(m, { rc: 0, extra: { PATH: `${bin}:${process.env.PATH}` } });
      assert.deepEqual([viejo.codigo, viejo.stdout, viejo.stderr], [0, '', ''], `${variante}: vencido por antiguedad`);
      assert.equal(fs.existsSync(m.args), true, variante);
      fs.rmSync(m.args);
      const candado = candadoViejo(m, process.pid, TOPE_S + Math.floor(MARGEN_S / 2));
      const joven = await correr(m, { rc: 0, extra: { PATH: `${bin}:${process.env.PATH}` } });
      assert.deepEqual([joven.codigo, joven.stdout, joven.stderr], [2, '', ''], `${variante}: sigue ocupado`);
      assert.ok(fs.existsSync(candado), variante);
    });
  }
});

test('sh: sin ningun stat que se pueda leer el candado de un PID vivo no se toca (falla cerrada)', async () => {
  await conTemporal(async (d) => {
    const m = await montar(d);
    const bin = path.join(d, 'bin-roto');
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, 'stat'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    const candado = candadoViejo(m, process.pid, VENCE_S + 30);
    const r = await correr(m, { rc: 0, extra: { PATH: `${bin}:${process.env.PATH}` } });
    assert.deepEqual([r.codigo, r.stdout, r.stderr], [2, '', '']);
    assert.ok(fs.existsSync(candado));
  });
});

// ---------- --estado faltante y candado sin pid (revision de codigo y de seguridad) ----------

test('sh: sin --estado, con --estado vacio o con una carpeta que no existe sale con 20 y la plantilla de CONFIG, sin lanzar node ni candado', async () => {
  const casos = {
    'sin --estado': (m) => ['--odin', '/x'],
    '--estado vacio': (m) => ['--estado', '', '--odin', '/x'],
    '--estado sin carpeta': (m) => ['--estado', path.join(path.dirname(m.estado), 'no-existe'), '--odin', '/x'],
    '--estado es un archivo': (m) => { fs.writeFileSync(path.join(path.dirname(m.estado), 'archivo'), 'x'); return ['--estado', path.join(path.dirname(m.estado), 'archivo'), '--odin', '/x']; },
    '--estado al final sin valor': () => ['--odin', '/x', '--estado'],
  };
  for (const [nombre, armar] of Object.entries(casos)) {
    await conTemporal(async (d) => {
      const m = await montar(d);
      const r = await correr(m, { rc: 0, argumentos: armar(m) });
      assert.equal(r.codigo, DESTINO_CONFIG, nombre);
      assert.match(r.stdout, plantilla(0, 'CAIDA'), nombre);
      assert.equal(r.stderr, '', nombre);
      assert.equal(fs.existsSync(m.args), false, `${nombre}: node no debe correr`);
      assert.deepEqual(fs.readdirSync(m.estado), [], nombre);
    });
  }
});

test('sh: el aviso de CONFIG sale por CEREBRO_AVISO si esta definido, solo con la plantilla', async () => {
  await conTemporal(async (d) => {
    const m = await montar(d, { aviso: '#!/bin/sh\nprintf "%s" "$1" > "$(dirname "$0")/mensaje.txt"\n' });
    const r = await correr(m, { rc: 0, argumentos: ['--odin', '/x'] });
    assert.equal(r.codigo, DESTINO_CONFIG);
    assert.equal(r.stdout, '');
    assert.match(`${fs.readFileSync(path.join(d, 'mensaje.txt'), 'utf8')}\n`, plantilla(0, 'CAIDA'));
    assert.equal(fs.existsSync(m.args), false);
  });
});

test('sh: un candado recien creado y sin pid (otra corrida lo esta creando) no se reclama: sale con 2 y queda intacto', async () => {
  for (const contenido of [undefined, '', 'no-es-un-numero\n']) {
    await conTemporal(async (d) => {
      const m = await montar(d);
      const candado = path.join(m.estado, 'recolector.candado');
      fs.mkdirSync(candado);
      if (contenido !== undefined) fs.writeFileSync(path.join(candado, 'pid'), contenido);
      const r = await correr(m, { rc: 0 });
      assert.deepEqual([r.codigo, r.stdout, r.stderr], [2, '', ''], String(contenido));
      assert.equal(fs.existsSync(m.args), false);
      assert.deepEqual(fs.readdirSync(m.estado), ['recolector.candado'], 'ni movido ni restos');
    });
  }
});

test('sh: un candado sin pid pero mas viejo que el vencimiento si se recupera', async () => {
  for (const contenido of [undefined, 'no-es-un-numero\n']) {
    await conTemporal(async (d) => {
      const m = await montar(d);
      const candado = path.join(m.estado, 'recolector.candado');
      fs.mkdirSync(candado);
      if (contenido !== undefined) fs.writeFileSync(path.join(candado, 'pid'), contenido);
      const fecha = new Date(Date.now() - (VENCE_S + 30) * 1000);
      if (contenido !== undefined) fs.utimesSync(path.join(candado, 'pid'), fecha, fecha);
      fs.utimesSync(candado, fecha, fecha);
      const r = await correr(m, { rc: 0 });
      assert.deepEqual([r.codigo, r.stdout, r.stderr], [0, '', ''], String(contenido));
      assert.equal(fs.existsSync(m.args), true);
      assert.deepEqual(fs.readdirSync(m.estado), []);
    });
  }
});
