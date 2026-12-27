// Apoyo de las pruebas de la medicion: esperar a que unos pids terminen y, si alguno sigue vivo, dar un diagnostico SIN rutas.
// Hijos propios inventados (`node -e`, unos cientos de ms); cada uno se apaga por su manejador, nunca por nombre.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { esperarFinDeProcesos, esperarFinDeProcesosMedido, lineasDeTardanza, diagnosticoDeProcesos, filaSinRutas, ESPERA_FIN_PROCESOS_MS } from './apoyo/procesos-vivos.mjs';
import { SEGUNDO_MS } from '../../recolector/constantes.mjs';

const TOPE_HOLGADO_MS = 3 * SEGUNDO_MS; // mucho mas largo que lo que tarda un hijo en morir: si la espera lo agotara, la prueba lo vería
const MARGEN_SOBRE_TOPE_MS = SEGUNDO_MS / 2;
const ESPERA_CORTA_MS = 270; // un hijo que ignora SIGTERM vence este tope
const SONDEO_RAPIDO_MS = 11;

const propios = [];
after(() => { for (const h of propios) if (h.exitCode === null && h.signalCode === null) h.kill('SIGKILL'); });
const lanzar = (codigo) => {
  const hijo = spawn(process.execPath, ['-e', codigo], { stdio: 'ignore' });
  propios.push(hijo);
  return hijo;
};
const cerrado = (hijo) => new Promise((r) => { if (hijo.exitCode !== null || hijo.signalCode !== null) r(); else hijo.once('close', r); });
/** Espera a que el hijo ya exista con su manejador de SIGTERM puesto (imprime «listo» por stdout). */
const lanzarYEsperarListo = (codigo) => new Promise((resolver, rechazar) => {
  const hijo = spawn(process.execPath, ['-e', codigo], { stdio: ['ignore', 'pipe', 'ignore'] });
  propios.push(hijo);
  hijo.once('error', rechazar);
  hijo.stdout.once('data', () => resolver(hijo));
});

test('la espera por omision es una constante con nombre de 2 s', () => {
  assert.equal(ESPERA_FIN_PROCESOS_MS, 2 * SEGUNDO_MS);
});

test('esperarFinDeProcesos: sin pids vivos (vacio) devuelve [] enseguida', async () => {
  const inicio = Date.now();
  assert.deepEqual(await esperarFinDeProcesos([], { esperaMs: TOPE_HOLGADO_MS }), []);
  assert.ok(Date.now() - inicio < 500, `tardo ${Date.now() - inicio} ms`);
});

test('esperarFinDeProcesos: un hijo que muere a los ~150 ms se ve terminar sin vencer el tope', async () => {
  const hijo = lanzar('setTimeout(() => {}, 150)');
  const inicio = Date.now();
  const vivos = await esperarFinDeProcesos([hijo.pid], { esperaMs: TOPE_HOLGADO_MS, sondeoMs: 10 });
  const tardo = Date.now() - inicio;
  await cerrado(hijo);
  assert.deepEqual(vivos, []);
  assert.ok(tardo < TOPE_HOLGADO_MS - MARGEN_SOBRE_TOPE_MS, `tardo ${tardo} ms, casi el tope de ${TOPE_HOLGADO_MS}`);
});

test('esperarFinDeProcesos + diagnosticoDeProcesos: un hijo que ignora SIGTERM vence el tope y se diagnostica sin rutas', async () => {
  const hijo = await lanzarYEsperarListo("process.on('SIGTERM', () => {}); setInterval(() => {}, 1000); console.log('listo')");
  try {
    hijo.kill('SIGTERM');
    const inicio = Date.now();
    const vivos = await esperarFinDeProcesos([hijo.pid, 0, -1], { esperaMs: 300, sondeoMs: 20 });
    assert.deepEqual(vivos, [hijo.pid]);
    assert.ok(Date.now() - inicio >= 250, 'espero casi todo el tope');

    const lineas = diagnosticoDeProcesos(vivos);
    const propia = lineas.filter((l) => l.includes(String(hijo.pid)));
    assert.equal(propia.length, 1, JSON.stringify(lineas));
    const linea = propia[0];
    const [pid, ppid, stat] = linea.trim().split(/\s+/);
    assert.equal(Number(pid), hijo.pid);
    assert.equal(Number(ppid), process.pid);
    assert.match(stat, /^[SR]/);
    assert.match(linea, /\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun) [A-Z][a-z]{2} +\d{1,2} \d\d:\d\d:\d\d \d{4}\b/, 'lstart');
    assert.match(linea, /\bnode$/, 'termina en el nombre del programa');
    assert.equal(linea.includes('/'), false, 'ni una barra');
    assert.equal(linea.includes(os.homedir()), false, 'ni el home');
    assert.equal(linea.includes('SIGTERM'), false, 'ni argumentos');
  } finally {
    hijo.kill('SIGKILL');
    await cerrado(hijo);
  }
});

test('diagnosticoDeProcesos: un pid que no existe da una linea fija', async () => {
  const hijo = lanzar('0');
  await cerrado(hijo);
  assert.deepEqual(diagnosticoDeProcesos([hijo.pid]), [`pid ${hijo.pid}: ya no existe`]);
});

test('pids invalidos (0, -1, 1, NaN, texto, decimal) no llegan a ps y no rompen', async () => {
  const malos = [0, -1, 1, NaN, 'x', 2.5, null, undefined];
  assert.deepEqual(diagnosticoDeProcesos(malos), []);
  assert.deepEqual(diagnosticoDeProcesos([]), []);
  assert.deepEqual(await esperarFinDeProcesos(malos, { esperaMs: 100 }), []);
});

test('diagnosticoDeProcesos: mezcla un pid vivo y uno muerto sin perder ninguno', async () => {
  const vivoHijo = await lanzarYEsperarListo("setInterval(() => {}, 1000); console.log('listo')");
  const muerto = lanzar('0');
  await cerrado(muerto);
  try {
    const lineas = diagnosticoDeProcesos([vivoHijo.pid, muerto.pid]);
    assert.equal(lineas.length, 2, JSON.stringify(lineas));
    assert.ok(lineas.some((l) => l.trim().startsWith(`${vivoHijo.pid} `)));
    assert.ok(lineas.includes(`pid ${muerto.pid}: ya no existe`));
  } finally {
    vivoHijo.kill('SIGKILL');
    await cerrado(vivoHijo);
  }
});

test('filaSinRutas: con la fecha de ps en 5 columnas deja pid, ppid, stat, fecha y solo el nombre del programa', () => {
  assert.equal(filaSinRutas('  4242  4141 S    Sun Dec 27 10:20:30 2026 /opt/inventado/bin/node --opcion secreta'), '4242 4141 S Sun Dec 27 10:20:30 2026 node');
});

test('filaSinRutas: si la fecha no tiene la forma esperada (otro idioma) no imprime nada del comando', () => {
  const fila = filaSinRutas('  4242  4141 S    2026年 12月 27日 10:20:30 /opt/inventado/bin/node --opcion secreta');
  assert.equal(fila, '4242 4141 S (formato de fecha de ps no reconocido)');
  assert.equal(fila.includes('inventado'), false);
  assert.equal(fila.includes('secreta'), false);
});

test('esperarFinDeProcesosMedido: sin pids vivos (vacio, ya muertos o invalidos) da vivos [] y tardanzas []', async () => {
  const muerto = lanzar('0');
  await cerrado(muerto);
  for (const pids of [[], [muerto.pid], [0, -1, 1, NaN, 'x', 2.5, null, undefined]]) {
    const r = await esperarFinDeProcesosMedido(pids, { esperaMs: TOPE_HOLGADO_MS, sondeoMs: SONDEO_RAPIDO_MS });
    assert.deepEqual(r, { vivos: [], tardanzas: [] }, JSON.stringify(pids));
  }
});

test('esperarFinDeProcesosMedido: un hijo que muere a los ~150 ms trae su tardanza, entera y bajo el tope', async () => {
  const hijo = lanzar('setTimeout(() => {}, 150)');
  const { vivos, tardanzas } = await esperarFinDeProcesosMedido([hijo.pid], { esperaMs: TOPE_HOLGADO_MS, sondeoMs: SONDEO_RAPIDO_MS });
  await cerrado(hijo);
  assert.deepEqual(vivos, []);
  assert.equal(tardanzas.length, 1, JSON.stringify(tardanzas));
  assert.equal(tardanzas[0].pid, hijo.pid);
  assert.ok(Number.isInteger(tardanzas[0].ms), `ms entero: ${tardanzas[0].ms}`);
  assert.ok(tardanzas[0].ms > 0 && tardanzas[0].ms < TOPE_HOLGADO_MS - MARGEN_SOBRE_TOPE_MS, `ms ${tardanzas[0].ms}`);
});

test('esperarFinDeProcesosMedido: un hijo que ignora SIGTERM queda en vivos y NO en tardanzas', async () => {
  const hijo = await lanzarYEsperarListo("process.on('SIGTERM', () => {}); setInterval(() => {}, 1000); console.log('listo')");
  try {
    hijo.kill('SIGTERM');
    const r = await esperarFinDeProcesosMedido([hijo.pid], { esperaMs: ESPERA_CORTA_MS, sondeoMs: SONDEO_RAPIDO_MS });
    assert.deepEqual(r.vivos, [hijo.pid]);
    assert.deepEqual(r.tardanzas, []);
  } finally {
    hijo.kill('SIGKILL');
    await cerrado(hijo);
  }
});

test('esperarFinDeProcesosMedido: mezcla un hijo que muere y otro que sigue; cada uno en su lista', async () => {
  const lento = await lanzarYEsperarListo("process.on('SIGTERM', () => {}); setInterval(() => {}, 1000); console.log('listo')");
  const breve = lanzar('setTimeout(() => {}, 150)');
  try {
    const r = await esperarFinDeProcesosMedido([lento.pid, breve.pid], { esperaMs: SEGUNDO_MS, sondeoMs: SONDEO_RAPIDO_MS });
    await cerrado(breve);
    assert.deepEqual(r.vivos, [lento.pid]);
    assert.deepEqual(r.tardanzas.map((t) => t.pid), [breve.pid]);
  } finally {
    lento.kill('SIGKILL');
    await cerrado(lento);
  }
});

test('esperarFinDeProcesos sigue devolviendo solo la lista de vivos (reutiliza la medida)', async () => {
  const hijo = lanzar('setTimeout(() => {}, 150)');
  const r = await esperarFinDeProcesos([hijo.pid], { esperaMs: TOPE_HOLGADO_MS, sondeoMs: SONDEO_RAPIDO_MS });
  await cerrado(hijo);
  assert.ok(Array.isArray(r));
  assert.deepEqual(r, []);
});

test('lineasDeTardanza: una linea fija por pid, sin rutas ni argumentos; vacia sin tardanzas', () => {
  assert.deepEqual(lineasDeTardanza([]), []);
  assert.deepEqual(lineasDeTardanza(undefined), []);
  assert.deepEqual(lineasDeTardanza([{ pid: 4242, ms: 163 }, { pid: 4343, ms: 0 }]), ['pid 4242: tardo 163 ms en morir', 'pid 4343: tardo 0 ms en morir']);
});
