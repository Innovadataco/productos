// Procesos de la medicion: lanzar bajo `/usr/bin/time` (-l en macOS, -v en Linux) guardando el PID del proceso medido, apagarlo SOLO por ese
// PID (y solo si es hijo de quien lo lanzo), y leer su RSS. Programas hijo inventados, de unos milisegundos.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { lanzarMedido, apagarPorPid, rssKb, banderaDeTime, CODIGOS_PID } from '../../scripts/medicion/procesos.mjs';
import { crearTemporal, borrar } from '../recolector/apoyo/temporal.mjs';
import { esperarHasta } from '../../scripts/medicion/contexto.mjs';

const vivo = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const dormir = (ms) => new Promise((r) => { setTimeout(r, ms); });
const propios = [];
const carpetas = [];
after(async () => {
  for (const p of propios) if (p.exitCode === null && p.signalCode === null) p.kill('SIGKILL');
  for (const d of carpetas) await borrar(d);
});
const temporal = async () => { const d = await crearTemporal('medicion-procesos-'); carpetas.push(d); return d; };
const ENTORNO = { PATH: process.env.PATH };
const KIB = 2 ** 10;
const TOPE_RAPIDO_MS = 3 * 10 ** 3;
const PLAZO_AMPLIO_MS = 10 * 10 ** 3;
const PLAZO_SIGKILL_MS = 400;

test('lanzarMedido: el PID guardado es el del proceso medido, y la salida de time -l se lee (real, CPU, RSS)', async () => {
  const dir = await temporal();
  const archivo = path.join(dir, 'su-pid.txt');
  const m = lanzarMedido({
    comando: process.execPath, dir, nombre: 'corto', entorno: ENTORNO,
    argumentos: ['-e', `require('fs').writeFileSync(process.argv[1], String(process.pid)); setTimeout(() => {}, 300)`, archivo],
  });
  const pid = await m.pid;
  const fin = await m.termino;
  assert.equal(String(pid), fs.readFileSync(archivo, 'utf8'));
  assert.equal(fin.codigo, 0);
  assert.ok(fin.medidas.realS >= 0.25 && fin.medidas.realS < 5, `real ${fin.medidas.realS}`);
  assert.ok(fin.medidas.rssMaxBytes > 1024 * 1024);
  assert.ok(fin.medidas.cpuS >= 0);
  assert.equal(await esperarHasta(() => !vivo(pid), PLAZO_AMPLIO_MS), true, 'el proceso medido sigue vivo tras terminar');
});

test('lanzarMedido: apagar() manda SIGTERM al proceso medido (no al envoltorio), espera su salida y no deja nada vivo', async () => {
  const dir = await temporal();
  const marca = path.join(dir, 'handler-listo.txt');
  const m = lanzarMedido({
    comando: process.execPath, dir, nombre: 'largo', entorno: ENTORNO,
    argumentos: ['-e', `process.on('SIGTERM', () => process.exit(0)); require('fs').writeFileSync(process.argv[1], 'ok'); setInterval(() => {}, 100)`, marca],
  });
  const pid = await m.pid;
  assert.equal(vivo(pid), true);
  assert.ok((await rssKb(pid)) > 1000);
  assert.equal(await esperarHasta(() => fs.existsSync(marca), PLAZO_AMPLIO_MS), true, 'el hijo instalo su manejador de SIGTERM');
  await m.apagar();
  const fin = await m.termino;
  assert.equal(fin.codigo, 0);
  assert.notEqual(fin.medidas, null, 'time imprimio sus medidas al salir el hijo');
  assert.equal(await esperarHasta(() => !vivo(pid), PLAZO_AMPLIO_MS), true, 'el proceso medido sigue vivo tras apagar()');
});

test('lanzarMedido: si el proceso ignora SIGTERM, apagar() lo termina con SIGKILL pasado el plazo', async () => {
  const dir = await temporal();
  const marca = path.join(dir, 'handler-listo.txt');
  const m = lanzarMedido({
    comando: process.execPath, dir, nombre: 'terco', entorno: ENTORNO,
    argumentos: ['-e', `process.on('SIGTERM', () => {}); require('fs').writeFileSync(process.argv[1], 'ok'); setInterval(() => {}, 100)`, marca],
  });
  const pid = await m.pid;
  assert.equal(await esperarHasta(() => fs.existsSync(marca), PLAZO_AMPLIO_MS), true, 'el hijo instalo su manejador de SIGTERM');
  await m.apagar({ esperaMs: PLAZO_SIGKILL_MS });
  await m.termino;
  assert.equal(await esperarHasta(() => !vivo(pid), PLAZO_AMPLIO_MS), true, 'el proceso medido sigue vivo tras apagar()');
});

test('lanzarMedido: cuenta las lineas de aviso del hijo y no las confunde con otras; un comando que no existe sale con 126 o 127', async () => {
  const dir = await temporal();
  const a = lanzarMedido({
    comando: process.execPath, dir, nombre: 'avisos', entorno: ENTORNO,
    argumentos: ['-e', `console.error('aviso: uno'); console.error('otra cosa'); console.error('aviso: dos')`],
  });
  const fin = await a.termino;
  assert.equal(fin.avisos, 2);
  const b = lanzarMedido({ comando: path.join(dir, 'no-existe'), dir, nombre: 'ausente', entorno: ENTORNO });
  assert.ok([126, 127].includes((await b.termino).codigo), 'sh no pudo ejecutar el comando');
});

test('apagarPorPid: solo apaga a un hijo de quien dice ser su padre; con otro padre lo deja vivo', async () => {
  const hijo = spawn(process.execPath, ['-e', 'setInterval(() => {}, 100)'], { stdio: 'ignore' });
  propios.push(hijo);
  const cerrado = new Promise((r) => { hijo.on('close', r); });
  await dormir(150);
  assert.equal(await apagarPorPid(hijo.pid, process.pid + 1), false, 'padre distinto: no se toca');
  assert.equal(vivo(hijo.pid), true);
  assert.equal(await apagarPorPid(hijo.pid, process.pid), true);
  await cerrado;
  assert.equal(vivo(hijo.pid), false);
  assert.equal(await apagarPorPid(hijo.pid, process.pid), false, 'ya no existe');
  assert.equal(await apagarPorPid(0, process.pid), false);
  assert.equal(await apagarPorPid(-5, process.pid), false);
  assert.equal(await apagarPorPid(process.pid, process.ppid), false, 'nunca a si mismo');
});

test('rssKb: un entero positivo para un proceso vivo y null para uno inexistente o un PID invalido', async () => {
  assert.ok((await rssKb(process.pid)) > 1000);
  assert.equal(await rssKb(2 ** 22 + 12345), null);
  assert.equal(await rssKb(-1), null);
  assert.equal(await rssKb('x'), null);
});

// Un `time` falso en `sh`, inventado, que se porta como el de GNU: acepta solo -v y rechaza cualquier otra opcion
// (en Linux, `-l` no existe), y al salir el hijo imprime en stderr el bloque de `time -v` con su estado de salida.
const TIME_GNU_FALSO = [
  '#!/bin/sh',
  'if [ "$1" != "-v" ]; then',
  '  echo "time: invalid option -- \'${1#-}\'" >&2',
  '  echo "Usage: time [-apvV] [-f format] [-o file] [--help] [--version] command [arg...]" >&2',
  '  exit 125',
  'fi',
  'shift',
  '"$@"',
  'estado=$?',
  'printf \'\\tCommand being timed: "ejemplo inventado"\\n\\tUser time (seconds): 0.25\\n\\tSystem time (seconds): 0.50\\n\' >&2',
  'printf \'\\tElapsed (wall clock) time (h:mm:ss or m:ss): 1:02.50\\n\\tMaximum resident set size (kbytes): 512\\n\' >&2',
  'printf \'\\tExit status: %s\\n\' "$estado" >&2',
  'exit "$estado"',
  '',
].join('\n');
const timeFalso = async (dir) => {
  const ruta = path.join(dir, 'time-gnu-falso');
  fs.writeFileSync(ruta, TIME_GNU_FALSO, { mode: 0o755 });
  return ruta;
};
const contra = async (promesa) => { try { await promesa; return null; } catch (e) { return e; } };

test('banderaDeTime: darwin usa -l; Linux y cualquier otra plataforma usan -v', () => {
  assert.equal(banderaDeTime('darwin'), '-l');
  for (const otra of ['linux', 'freebsd', 'win32', '', undefined, null, 5]) assert.equal(banderaDeTime(otra), '-v', String(otra));
  assert.equal(banderaDeTime(process.platform), process.platform === 'darwin' ? '-l' : '-v');
});

test('lanzarMedido con un time estilo GNU (solo -v): PID del proceso medido, apagado por PID, avisos y medidas salen bien', async () => {
  const dir = await temporal();
  const time = await timeFalso(dir);
  const archivo = path.join(dir, 'su-pid.txt');
  const corto = lanzarMedido({
    comando: process.execPath, dir, nombre: 'gnu-corto', entorno: ENTORNO, time, bandera: banderaDeTime('linux'),
    argumentos: ['-e', `require('fs').writeFileSync(process.argv[1], String(process.pid)); console.error('aviso: uno'); console.error('otra cosa'); console.error('aviso: dos')`, archivo],
  });
  const pidCorto = await corto.pid;
  const finCorto = await corto.termino;
  assert.equal(String(pidCorto), fs.readFileSync(archivo, 'utf8'));
  assert.equal(finCorto.codigo, 0);
  assert.equal(finCorto.avisos, 2, 'las lineas del bloque de time no cuentan como avisos');
  assert.deepEqual(finCorto.medidas, { realS: 62.5, userS: 0.25, sysS: 0.5, cpuS: 0.75, rssMaxBytes: 512 * KIB });
  assert.equal(finCorto.error, null);

  const marca = path.join(dir, 'handler-listo.txt');
  const largo = lanzarMedido({
    comando: process.execPath, dir, nombre: 'gnu-largo', entorno: ENTORNO, time, bandera: '-v',
    argumentos: ['-e', `process.on('SIGTERM', () => process.exit(0)); require('fs').writeFileSync(process.argv[1], 'ok'); setInterval(() => {}, 100)`, marca],
  });
  const pid = await largo.pid;
  assert.equal(vivo(pid), true);
  assert.ok((await rssKb(pid)) > 100);
  assert.equal(await esperarHasta(() => fs.existsSync(marca), PLAZO_AMPLIO_MS), true, 'el hijo instalo su manejador de SIGTERM');
  await largo.apagar();
  const fin = await largo.termino;
  assert.equal(fin.codigo, 0);
  assert.notEqual(fin.medidas, null, 'el bloque -v se leyo al salir el hijo');
  assert.equal(await esperarHasta(() => !vivo(pid), PLAZO_AMPLIO_MS), true, 'el proceso medido sigue vivo tras apagar()');
});

test('lanzarMedido con un time estilo GNU: un hijo que sale con error conserva su codigo, y el bloque se lee igual', async () => {
  const dir = await temporal();
  const m = lanzarMedido({
    comando: process.execPath, dir, nombre: 'gnu-falla', entorno: ENTORNO, time: await timeFalso(dir), bandera: '-v', argumentos: ['-e', 'process.exit(3)'],
  });
  await m.pid;
  const fin = await m.termino;
  assert.equal(fin.codigo, 3);
  assert.equal(fin.medidas.rssMaxBytes, 512 * KIB);
});

test('lanzarMedido: si time rechaza la bandera (como GNU con -l), el PID falla enseguida con PID_AUSENTE, no a los 5 s, y termino lo dice', async () => {
  const dir = await temporal();
  const inicio = Date.now();
  const m = lanzarMedido({ comando: process.execPath, dir, nombre: 'rechazo', entorno: ENTORNO, time: await timeFalso(dir), bandera: '-l', argumentos: ['-e', '0'] });
  const error = await contra(m.pid);
  assert.equal(error?.codigo, CODIGOS_PID.PID_AUSENTE);
  assert.equal(error.message, 'pid: PID_AUSENTE');
  assert.ok(Date.now() - inicio < TOPE_RAPIDO_MS, `tardo ${Date.now() - inicio} ms`);
  const fin = await m.termino;
  assert.equal(fin.codigo, 125);
  assert.equal(fin.medidas, null);
  assert.equal(fin.error, CODIGOS_PID.PID_AUSENTE);
  await m.apagar();
});

test('lanzarMedido: si /usr/bin/time no existe, el error es TIME_AUSENTE (lista cerrada, sin ruta) y no «no guardo su PID»', async () => {
  const dir = await temporal();
  const ausente = path.join(dir, 'no-hay-time');
  const inicio = Date.now();
  const m = lanzarMedido({ comando: process.execPath, dir, nombre: 'sin-time', entorno: ENTORNO, time: ausente, argumentos: ['-e', '0'] });
  const error = await contra(m.pid);
  assert.equal(error?.codigo, CODIGOS_PID.TIME_AUSENTE);
  assert.equal(error.message, 'pid: TIME_AUSENTE');
  assert.equal(error.message.includes(dir), false, 'ni la ruta en el mensaje');
  assert.ok(Date.now() - inicio < TOPE_RAPIDO_MS, `tardo ${Date.now() - inicio} ms`);
  const fin = await m.termino;
  assert.deepEqual([fin.codigo, fin.medidas, fin.error], [null, null, CODIGOS_PID.TIME_AUSENTE]);
  await m.apagar();
  assert.deepEqual(Object.keys(CODIGOS_PID).sort(), ['PID_AUSENTE', 'TIME_AUSENTE']);
  assert.ok(Object.isFrozen(CODIGOS_PID));
});
