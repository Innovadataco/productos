// Prueba de humo del flujo COMPLETO de la medicion con parametros minimos (2 corridas, ~4 s de residente, 2 repeticiones):
// termina en menos de 60 s, escribe sus JSON, imprime una linea por fase y el veredicto, y no deja procesos ni carpetas.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { leerParametros } from '../../scripts/medicion/parametros.mjs';
import { SEGUNDO_MS, MINUTO_MS, INTERVALO_MINIMO_MS } from '../../recolector/constantes.mjs';
import { ejecutarMedicion } from '../../scripts/medicion/medir.mjs';
import { crearContexto, lanzarPropio, dormir } from '../../scripts/medicion/contexto.mjs';
import { crearTemporal, borrar } from '../recolector/apoyo/temporal.mjs';
import { esperarFinDeProcesosMedido, lineasDeTardanza, diagnosticoDeProcesos, ESPERA_FIN_PROCESOS_MS } from './apoyo/procesos-vivos.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const PROGRAMA = path.resolve(AQUI, '../../scripts/medicion/medir.mjs');
const TOPE_MS = 60 * 1000;
/** Margen sobre el intervalo minimo entre corridas para que la 2.ª corrida del arnes quepa: cubre lo que dura la 1.ª (~0,4 s en el Mac) y la carga del CI. Si el intervalo sube, la ventana crece sola. */
const MARGEN_SEGUNDA_CORRIDA_MS = 2000;
const ARNES_MIN = (INTERVALO_MINIMO_MS + MARGEN_SEGUNDA_CORRIDA_MS) / MINUTO_MS;
const MINIMOS = {
  '--corridas': '2', '--intervalo-s': '1', '--residente-min': '0.07', '--muestreo-s': '1', '--arnes-min': String(ARNES_MIN), '--repeticiones': '2',
  '--pausa-rep-s': '0.3', '--transcripciones': '3', '--mib-por-transcripcion': '0.0625', '--commits': '12', '--commits-bandeja': '4',
  '--commits-repos': '3', '--cambio-transcripcion-s': '0.5', '--cambio-bandeja-s': '1', '--cambio-commit-s': '1.5',
};
/** Las opciones minimas, con `cambios` encima. */
const opciones = (cambios = {}) => Object.entries({ ...MINIMOS, ...cambios }).flat();

const carpetas = [];
after(async () => { for (const d of carpetas) await borrar(d); });
const temporal = async () => { const d = await crearTemporal('medicion-humo-'); carpetas.push(d); return d; };
const vivo = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

test('humo: las cuatro fases con parametros minimos terminan en menos de 60 s, escriben sus JSON y no dejan nada', async (t) => {
  const [tmp, salida] = [await temporal(), await temporal()];
  const { valor } = leerParametros(['--salida', salida, '--tmp', tmp, ...opciones()]);
  const lineas = [];
  const inicio = Date.now();
  const r = await ejecutarMedicion(valor, { escribir: (l) => lineas.push(l) });
  assert.ok(Date.now() - inicio < TOPE_MS, `tardo ${Date.now() - inicio} ms`);

  const archivos = fs.readdirSync(salida).sort();
  assert.deepEqual(archivos, [
    'fase1-recolectar-cambios.json', 'fase1-recolectar-reposo.json', 'fase2-residente-cambios.json', 'fase2-residente-reposo.json',
    'fase3-arnes-cambios.json', 'fase3-arnes-reposo.json', 'fase4-punta-a-punta.json', 'resumen.json',
  ]);
  const json = (n) => JSON.parse(fs.readFileSync(path.join(salida, n), 'utf8'));
  const f1 = json('fase1-recolectar-reposo.json');
  assert.equal(f1.corridas, 2);
  assert.equal(f1.fallidas, 0, JSON.stringify(f1.codigos));
  assert.ok(f1.cpuSPorHora > 0 && f1.rssMaxBytes > 0);
  const f2 = json('fase2-residente-cambios.json');
  assert.equal(f2.codigo, 0);
  assert.ok(f2.muestras.length >= 3 && f2.cpuSPorHora > 0 && f2.rssMaxBytes > 0 && f2.bytesRecibidos > 0);
  assert.equal(typeof f2.pendienteMbH, 'number');
  const f3 = json('fase3-arnes-cambios.json');
  assert.ok(
    f3.corridas >= 2 && f3.lecturasPorFuente.estado === f3.corridas,
    `fase 3: corridas ${f3.corridas}, lecturasPorFuente ${JSON.stringify(f3.lecturasPorFuente)}, ventana ${f3.duracionS} s para un intervalo minimo de ${INTERVALO_MINIMO_MS} ms (margen ${MARGEN_SEGUNDA_CORRIDA_MS} ms)`,
  );
  const f4 = json('fase4-punta-a-punta.json');
  assert.deepEqual([f4.recibidas, f4.perdidas], [2, 0]);
  assert.ok(f4.maximoMs > 0 && f4.maximoMs < 5 * SEGUNDO_MS, `punta a punta ${f4.maximoMs} ms`);

  assert.equal(lineas.filter((l) => l.startsWith('fase ')).length, 7);
  assert.ok(lineas.some((l) => l.startsWith('VEREDICTO · ')));
  assert.equal(r.veredicto.criterios.length, 5);
  assert.deepEqual(json('resumen.json').veredicto, r.veredicto);
  const todo = [...lineas, ...archivos.map((n) => fs.readFileSync(path.join(salida, n), 'utf8'))].join('\n');
  for (const prohibido of [os.homedir(), tmp, salida]) assert.equal(todo.includes(prohibido), false, 'ni rutas en lo impreso ni en los JSON');

  assert.ok(r.pids.length >= 10);
  const { vivos, tardanzas } = await esperarFinDeProcesosMedido(r.pids);
  if (tardanzas.length > 0) t.diagnostic(lineasDeTardanza(tardanzas).join('; '));
  assert.deepEqual(vivos, [], `ningun proceso lanzado sigue vivo tras ${ESPERA_FIN_PROCESOS_MS} ms:\n${diagnosticoDeProcesos(vivos).join('\n')}`);
  assert.deepEqual(fs.readdirSync(tmp), [], 'la carpeta temporal se borro');
});

test('humo: --fases elige solo las fases pedidas, y el veredicto sale INCONCLUSO sin los datos de las otras', async () => {
  const [tmp, salida] = [await temporal(), await temporal()];
  const { valor } = leerParametros(['--salida', salida, '--tmp', tmp, ...opciones({ '--fases': '3' })]);
  const lineas = [];
  const r = await ejecutarMedicion(valor, { escribir: (l) => lineas.push(l) });
  assert.deepEqual(fs.readdirSync(salida).sort(), ['fase3-arnes-cambios.json', 'fase3-arnes-reposo.json', 'resumen.json']);
  assert.equal(r.veredicto.aceptado, null);
  assert.ok(lineas.includes('VEREDICTO · INCONCLUSO'));
  assert.deepEqual(fs.readdirSync(tmp), []);
});

test('limpiar: apaga por su manejador los procesos propios y borra la carpeta temporal, y repetirlo no hace dano', async () => {
  const tmp = await temporal();
  const { valor } = leerParametros(['--salida', await temporal(), '--tmp', tmp]);
  const ctx = crearContexto(valor, { escribir: () => {} });
  const largo = lanzarPropio(ctx, process.execPath, ['-e', 'setInterval(() => {}, 100)']);
  await dormir(200);
  assert.equal(largo.vivo(), true);
  assert.equal(fs.readdirSync(tmp).length, 1);
  await ctx.limpiar();
  assert.equal(largo.vivo(), false);
  assert.equal(vivo(largo.hijo.pid), false);
  assert.deepEqual(fs.readdirSync(tmp), []);
  await ctx.limpiar();
});

test('CLI: parametros invalidos salen con 2 sin crear nada; SIGTERM en plena medicion sale con 130 y limpia todo', async () => {
  const [tmp, salida] = [await temporal(), await temporal()];
  const mala = spawn(process.execPath, [PROGRAMA, '--salida', 'relativa'], { stdio: 'ignore' });
  assert.equal(await new Promise((r) => { mala.on('close', r); }), 2);

  const largo = ['--salida', salida, '--tmp', tmp, ...opciones({ '--corridas': '30', '--intervalo-s': '5', '--fases': '1' })];
  const hijo = spawn(process.execPath, [PROGRAMA, ...largo], { env: { PATH: process.env.PATH }, stdio: 'ignore' });
  const cierre = new Promise((resolver) => { hijo.on('close', (codigo, senal) => resolver({ codigo, senal })); });
  const limite = Date.now() + 30 * 1000;
  while (fs.readdirSync(tmp).length === 0 && Date.now() < limite) await dormir(50);
  assert.equal(fs.readdirSync(tmp).length, 1, 'la medicion arranco y creo su carpeta');
  await dormir(2.5 * SEGUNDO_MS);
  hijo.kill('SIGTERM');
  assert.deepEqual(await cierre, { codigo: 130, senal: null });
  assert.deepEqual(fs.readdirSync(tmp), [], 'la interrupcion limpio la carpeta temporal');
});
