// Arnes de contadores de la fase 3: corridas por minuto y fuentes RELEIDAS por corrida del residente. Una fuente cuenta como
// releida cuando su lectura toca la configuracion o las dependencias (un acierto de la memoria por fuente no las toca).
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { crearContadores, envolverRecolectar, medirArnes } from '../../scripts/medicion/arnes-contadores.mjs';
import { crearFuentes, escenario, aplicarCambio } from '../../scripts/medicion/fuentes-ficticias.mjs';
import { crearTemporal, borrar } from '../recolector/apoyo/temporal.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const PROGRAMA = path.resolve(AQUI, '../../scripts/medicion/arnes-contadores.mjs');
const KIB = 1024;
const PEQUENO = { transcripciones: 3, bytesPorTranscripcion: 16 * KIB, commits: 8, commitsBandeja: 3, commitsRepos: 3 };
const creados = [];
after(async () => { for (const d of creados) await borrar(d); });
const dormir = (ms) => new Promise((r) => { setTimeout(r, ms); });

async function montar(nombre = 'arnes') {
  const raiz = await crearTemporal('medicion-arnes-');
  creados.push(raiz);
  const fuentes = crearFuentes({ raiz, ...PEQUENO });
  return { raiz, fuentes, esc: escenario(fuentes, nombre) };
}

test('crearContadores: cuenta corridas y lecturas por fuente y resume por minuto y por corrida', () => {
  const c = crearContadores();
  c.corrida(); c.corrida(); c.corrida(); c.corrida();
  c.lectura('estado'); c.lectura('estado'); c.lectura('estado'); c.lectura('estado'); c.lectura('bandeja'); c.lectura('commits');
  const r = c.resumen(120);
  assert.equal(r.corridas, 4);
  assert.equal(r.corridasPorMin, 2);
  assert.deepEqual(r.lecturasPorFuente, { estado: 4, bandeja: 1, commits: 1 });
  assert.equal(r.lecturasTotales, 6);
  assert.equal(r.releidasPorCorrida, 1.5);
  assert.deepEqual(r.releidasPorCorridaPorFuente, { estado: 1, bandeja: 0.25, commits: 0.25 });
});

test('crearContadores: sin corridas o sin duracion no divide por cero', () => {
  const r = crearContadores().resumen(0);
  assert.equal(r.corridas, 0);
  assert.equal(r.corridasPorMin, null);
  assert.equal(r.releidasPorCorrida, null);
  assert.deepEqual(r.lecturasPorFuente, {});
});

test('envolverRecolectar: una fuente que toca config o deps cuenta como releida; la que se sirve de memoria, no', async () => {
  const contadores = crearContadores();
  const registro = [
    { nombre: 'estado', leer: async (config) => ({ ok: true, valor: config.estado }) },
    { nombre: 'bandeja', leer: async () => ({ ok: true, valor: 'servida de memoria' }) },
    { nombre: 'commits', leer: async (_c, deps) => ({ ok: true, valor: typeof deps.leerCommits }) },
  ];
  let recibido = null;
  const recolectar = async (datos) => {
    recibido = datos;
    const resultados = [];
    for (const f of datos.registro) resultados.push(await f.leer({ estado: '/inventado/estado' }, { leerCommits: () => 1 }, 0, {}));
    return { ok: true, valor: resultados };
  };
  const envuelta = envolverRecolectar({ recolectar, contadores });
  const r = await envuelta({ config: { x: 1 }, ahoraMs: 5, deps: { y: 2 }, registro });
  assert.equal(r.ok, true);
  assert.deepEqual(r.valor.map((v) => v.valor), ['/inventado/estado', 'servida de memoria', 'function'], 'los valores pasan intactos por el proxy');
  assert.deepEqual(contadores.resumen(60).lecturasPorFuente, { estado: 1, commits: 1 });
  assert.equal(contadores.resumen(60).corridas, 1);
  assert.equal(recibido.ahoraMs, 5);
  assert.deepEqual(recibido.registro.map((f) => f.nombre), ['estado', 'bandeja', 'commits']);
});

test('envolverRecolectar: una excepcion de la lectura sube igual, y la lectura contada antes de fallar queda contada', async () => {
  const contadores = crearContadores();
  const registro = [{ nombre: 'vigia', leer: async (config) => { void config.vigia; throw new Error('falla inventada'); } }];
  const envuelta = envolverRecolectar({ recolectar: async ({ registro: r }) => r[0].leer({ vigia: 'x' }, {}, 0, {}), contadores });
  await assert.rejects(envuelta({ registro }), /falla inventada/);
  assert.deepEqual(contadores.resumen(60).lecturasPorFuente, { vigia: 1 });
});

test('medirArnes: con el residente REAL sobre fuentes ficticias, la primera corrida lee todo y despues solo lo que cambia', async () => {
  const { fuentes, esc } = await montar();
  const cambio = dormir(1800).then(() => aplicarCambio({ fuentes, tipo: 'bandeja' }));
  const r = await medirArnes({ argv: esc.argv, duracionS: 4 });
  await cambio;
  assert.ok(r.corridas >= 2, `corridas ${r.corridas}`);
  assert.equal(r.lecturasPorFuente.commits, 1, 'los commits no se vigilan: solo se leen al empezar');
  assert.equal(r.lecturasPorFuente.vigia, 1);
  assert.equal(r.lecturasPorFuente.sesiones, 1);
  assert.equal(r.lecturasPorFuente.estado, r.corridas, 'estado se lee en cada corrida');
  assert.equal(r.lecturasPorFuente.despliegues, r.corridas);
  assert.ok(r.lecturasPorFuente.bandeja >= 2, 'la BANDEJA cambio: se releyo');
  assert.ok(r.releidasPorCorrida > 2 && r.releidasPorCorrida < 8);
  assert.ok(Math.abs(r.duracionS - 4) < 1);
  assert.equal(r.salidaForzada, null);
  assert.equal(fs.existsSync(path.join(esc.estado, 'recolector.candado')), false, 'candado liberado');
});

test('medirArnes: una configuracion invalida falla con un mensaje fijo', async () => {
  await assert.rejects(medirArnes({ argv: ['--odin', '/x'], duracionS: 1 }), /no arranco/);
});

test('modo CLI: escribe el JSON de resultados en --salida y sale con 0; opciones invalidas, con 2', async () => {
  const { raiz, esc } = await montar('cli');
  const salida = path.join(raiz, 'arnes.json');
  const hijo = spawn(process.execPath, [PROGRAMA, '--duracion-s', '2', '--salida', salida, ...esc.argv], { env: { PATH: process.env.PATH, HOME: raiz }, stdio: 'ignore' });
  const cierre = await new Promise((resolver) => { hijo.on('close', (codigo, senal) => resolver({ codigo, senal })); });
  assert.deepEqual(cierre, { codigo: 0, senal: null });
  const json = JSON.parse(fs.readFileSync(salida, 'utf8'));
  assert.ok(json.corridas >= 1 && typeof json.corridasPorMin === 'number');
  assert.equal(json.lecturasPorFuente.estado, json.corridas);
  const mala = spawn(process.execPath, [PROGRAMA, '--duracion-s', 'mucho'], { stdio: 'ignore' });
  assert.equal((await new Promise((r) => { mala.on('close', r); })), 2);
});
