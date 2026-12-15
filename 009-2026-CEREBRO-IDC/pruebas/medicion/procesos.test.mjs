// Procesos de la medicion: lanzar bajo `/usr/bin/time -l` guardando el PID del proceso medido, apagarlo SOLO por ese
// PID (y solo si es hijo de quien lo lanzo), y leer su RSS. Programas hijo inventados, de unos milisegundos.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { lanzarMedido, apagarPorPid, rssKb } from '../../scripts/medicion/procesos.mjs';
import { crearTemporal, borrar } from '../recolector/apoyo/temporal.mjs';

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
  assert.equal(vivo(pid), false);
});

test('lanzarMedido: apagar() manda SIGTERM al proceso medido (no al envoltorio), espera su salida y no deja nada vivo', async () => {
  const dir = await temporal();
  const m = lanzarMedido({
    comando: process.execPath, dir, nombre: 'largo', entorno: ENTORNO,
    argumentos: ['-e', `process.on('SIGTERM', () => process.exit(0)); setInterval(() => {}, 100)`],
  });
  const pid = await m.pid;
  assert.equal(vivo(pid), true);
  assert.ok((await rssKb(pid)) > 1000);
  await dormir(400);
  await m.apagar();
  const fin = await m.termino;
  assert.equal(fin.codigo, 0);
  assert.notEqual(fin.medidas, null, 'time imprimio sus medidas al salir el hijo');
  assert.equal(vivo(pid), false);
});

test('lanzarMedido: si el proceso ignora SIGTERM, apagar() lo termina con SIGKILL pasado el plazo', async () => {
  const dir = await temporal();
  const m = lanzarMedido({
    comando: process.execPath, dir, nombre: 'terco', entorno: ENTORNO,
    argumentos: ['-e', `process.on('SIGTERM', () => {}); setInterval(() => {}, 100)`],
  });
  const pid = await m.pid;
  await dormir(300);
  await m.apagar({ esperaMs: 400 });
  await m.termino;
  assert.equal(vivo(pid), false);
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
