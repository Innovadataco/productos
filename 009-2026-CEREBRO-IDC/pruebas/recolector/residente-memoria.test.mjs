import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { crearMemoriaFuentes } from '../../recolector/memoria-fuentes.mjs';
import { REGISTRO, NOMBRES_FUENTES, leerFuentes } from '../../recolector/fuentes.mjs';
import { LATIDO_FOTO_MS, SEGUNDO_MS } from '../../recolector/constantes.mjs';
import { recolectar, dependenciasReales } from '../../recolector/recolectar.mjs';
import { crearGit } from '../../recolector/git.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { montarEscenario } from './apoyo/escenario.mjs';
import { confirmar, entorno, fijarRefRemoto, revParse } from './apoyo/repo-git.mjs';
import { validarFoto } from './apoyo/validar-simulado.mjs';

const T0 = Date.parse('2027-01-15T15:00:00Z');
const CONFIG = Object.freeze({ nombre: 'config-ficticia' });

/** Registro con las mismas ocho fuentes, que cuenta cuantas veces se lee cada una. */
function registroContado() {
  const lecturas = Object.fromEntries(NOMBRES_FUENTES.map((n) => [n, 0]));
  const registro = NOMBRES_FUENTES.map((nombre) => Object.freeze({
    nombre,
    leer: async () => {
      lecturas[nombre] += 1;
      return { ok: true, valor: { nombre, version: lecturas[nombre] } };
    },
  }));
  return { registro, lecturas };
}

const leer = (memoria, ahoraMs) => leerFuentes({ config: CONFIG, deps: {}, ahoraMs, registro: memoria.registro });

test('memoria: el registro envuelto conserva los nombres y el orden del REGISTRO real', () => {
  const m = crearMemoriaFuentes({ registro: REGISTRO });
  assert.deepEqual(m.registro.map((f) => f.nombre), REGISTRO.map((f) => f.nombre));
  assert.deepEqual(m.registro.map((f) => f.nombre), [...NOMBRES_FUENTES]);
  assert.ok(m.registro.every((f) => typeof f.leer === 'function'));
  assert.ok(Object.isFrozen(m.registro));
});

test('memoria: por omision envuelve el REGISTRO real', () => {
  assert.deepEqual(crearMemoriaFuentes().registro.map((f) => f.nombre), [...NOMBRES_FUENTES]);
});

test('memoria: una fuente limpia y de menos de un latido no se relee; `estado` y `despliegues` siempre', async () => {
  const { registro, lecturas } = registroContado();
  const m = crearMemoriaFuentes({ registro });
  await leer(m, T0);
  await leer(m, T0 + 1000);
  await leer(m, T0 + LATIDO_FOTO_MS - 1);
  for (const n of NOMBRES_FUENTES) {
    const esperado = n === 'estado' || n === 'despliegues' ? 3 : 1;
    assert.equal(lecturas[n], esperado, n);
  }
});

test('memoria: la fuente limpia devuelve el mismo valor que guardo', async () => {
  const { registro } = registroContado();
  const m = crearMemoriaFuentes({ registro });
  const a = await leer(m, T0);
  const b = await leer(m, T0 + 1000);
  assert.equal(a.ok, true);
  assert.deepEqual(b.valor.bandeja, a.valor.bandeja);
  assert.equal(b.valor.bandeja.version, 1);
  assert.equal(b.valor.estado.version, 2);
});

test('memoria: una fuente marcada sucia se relee una vez y vuelve a quedar guardada', async () => {
  const { registro, lecturas } = registroContado();
  const m = crearMemoriaFuentes({ registro });
  await leer(m, T0);
  assert.deepEqual(m.marcarSucia('bandeja'), { ok: true, valor: true });
  await leer(m, T0 + 1000);
  await leer(m, T0 + 2000);
  assert.equal(lecturas.bandeja, 2);
  for (const n of ['historial', 'odin', 'sesiones', 'vigia', 'commits']) assert.equal(lecturas[n], 1, n);
});

test('memoria: al cumplirse el latido se relee TODO', async () => {
  const { registro, lecturas } = registroContado();
  const m = crearMemoriaFuentes({ registro });
  await leer(m, T0);
  await leer(m, T0 + LATIDO_FOTO_MS);
  for (const n of NOMBRES_FUENTES) assert.equal(lecturas[n], 2, n);
});

test('memoria: marcarTodas obliga a releer todas en la siguiente corrida', async () => {
  const { registro, lecturas } = registroContado();
  const m = crearMemoriaFuentes({ registro });
  await leer(m, T0);
  assert.deepEqual(m.marcarTodas(), { ok: true, valor: true });
  await leer(m, T0 + 1000);
  for (const n of NOMBRES_FUENTES) assert.equal(lecturas[n], 2, n);
});

test('memoria: marcar `estado` o `despliegues` es valido y no cambia nada (ya se leen siempre)', async () => {
  const { registro, lecturas } = registroContado();
  const m = crearMemoriaFuentes({ registro });
  await leer(m, T0);
  assert.equal(m.marcarSucia('estado').ok, true);
  assert.equal(m.marcarSucia('despliegues').ok, true);
  await leer(m, T0 + 1000);
  assert.equal(lecturas.estado, 2);
  assert.equal(lecturas.despliegues, 2);
  assert.equal(lecturas.bandeja, 1);
});

test('memoria: un nombre fuera de la lista cerrada se rechaza y no marca nada', async () => {
  const { registro, lecturas } = registroContado();
  const m = crearMemoriaFuentes({ registro });
  await leer(m, T0);
  for (const malo of ['otra', '', '__proto__', 'constructor', 'BANDEJA', undefined, null, 7, {}, ['bandeja']]) {
    assert.deepEqual(m.marcarSucia(malo), { ok: false, codigo: 'FUENTE' }, String(malo));
  }
  await leer(m, T0 + 1000);
  assert.equal(lecturas.bandeja, 1);
});

test('memoria: una lectura fallida no se guarda y la siguiente vuelve a leer', async () => {
  let n = 0;
  const registro = [Object.freeze({
    nombre: 'bandeja',
    leer: async () => { n += 1; return n === 1 ? { ok: false } : { ok: true, valor: { n } }; },
  })];
  const m = crearMemoriaFuentes({ registro });
  const a = await leerFuentes({ config: CONFIG, deps: {}, ahoraMs: T0, registro: m.registro });
  assert.equal(a.ok, false);
  const b = await leerFuentes({ config: CONFIG, deps: {}, ahoraMs: T0 + 1, registro: m.registro });
  assert.equal(b.ok, true);
  await leerFuentes({ config: CONFIG, deps: {}, ahoraMs: T0 + 2, registro: m.registro });
  assert.equal(n, 2);
});

test('memoria: una marca que llega MIENTRAS se lee deja la fuente sucia (no se guarda como limpia)', async () => {
  let n = 0;
  let m;
  const registro = [Object.freeze({
    nombre: 'bandeja',
    leer: async () => { n += 1; if (n === 1) m.marcarSucia('bandeja'); return { ok: true, valor: { n } }; },
  })];
  m = crearMemoriaFuentes({ registro });
  await leerFuentes({ config: CONFIG, deps: {}, ahoraMs: T0, registro: m.registro });
  await leerFuentes({ config: CONFIG, deps: {}, ahoraMs: T0 + 1, registro: m.registro });
  assert.equal(n, 2);
  await leerFuentes({ config: CONFIG, deps: {}, ahoraMs: T0 + 2, registro: m.registro });
  assert.equal(n, 2);
});

test('memoria: un reloj que retrocede no sirve un valor guardado «del futuro»', async () => {
  const { registro, lecturas } = registroContado();
  const m = crearMemoriaFuentes({ registro });
  await leer(m, T0);
  await leer(m, T0 - 1000);
  assert.equal(lecturas.bandeja, 2);
});

test('memoria: pasa a la fuente real los mismos argumentos (config, deps, ahoraMs, previos)', async () => {
  const vistos = [];
  const registro = [Object.freeze({ nombre: 'commits', leer: async (...a) => { vistos.push(a); return { ok: true, valor: 1 }; } })];
  const deps = { marca: 'deps' };
  const m = crearMemoriaFuentes({ registro });
  await leerFuentes({ config: CONFIG, deps, ahoraMs: T0, registro: m.registro });
  assert.equal(vistos[0][0], CONFIG);
  assert.equal(vistos[0][1], deps);
  assert.equal(vistos[0][2], T0);
  assert.equal(typeof vistos[0][3], 'object', 'previos: los valores ya leidos, que la fuente commits necesita');
});

test('memoria: una fuente ajena a la lista cerrada no se guarda y leerFuentes la sigue rechazando', async () => {
  let n = 0;
  const registro = [Object.freeze({ nombre: 'otra', leer: async () => { n += 1; return { ok: true, valor: 1 }; } })];
  const m = crearMemoriaFuentes({ registro });
  assert.equal(m.registro[0].nombre, 'otra');
  const r = await leerFuentes({ config: CONFIG, deps: {}, ahoraMs: T0, registro: m.registro });
  assert.deepEqual(r, { ok: false, fuente: 'otra', salida: 61 });
  assert.equal(n, 0);
});

test('memoria: dos memorias son independientes (sin estado compartido)', async () => {
  const a = registroContado();
  const b = registroContado();
  const ma = crearMemoriaFuentes({ registro: a.registro });
  const mb = crearMemoriaFuentes({ registro: b.registro });
  await leer(ma, T0);
  await leer(mb, T0);
  ma.marcarTodas();
  await leer(ma, T0 + 1000);
  await leer(mb, T0 + 1000);
  assert.equal(a.lecturas.bandeja, 2);
  assert.equal(b.lecturas.bandeja, 1);
});

test('memoria: los commits «nuevos» de una lectura se sirven como no nuevos desde la cache (no se repiten sus eventos)', async () => {
  let lecturas = 0;
  const commit = Object.freeze({ sha: 'a'.repeat(40), ms: T0, repo: 'codigo', nuevo: true });
  const valor = Object.freeze({ commits: Object.freeze([commit]), puntas: Object.freeze({ codigo: commit.sha }) });
  const registro = [Object.freeze({ nombre: 'commits', leer: async () => { lecturas += 1; return { ok: true, valor }; } })];
  const m = crearMemoriaFuentes({ registro });
  const leerEn = (ms) => leerFuentes({ config: CONFIG, deps: {}, ahoraMs: ms, registro: m.registro });
  assert.equal((await leerEn(T0)).valor.commits.commits[0].nuevo, true, 'la lectura real conserva su marca');
  const cacheada = (await leerEn(T0 + SEGUNDO_MS)).valor.commits;
  assert.equal(cacheada.commits[0].nuevo, false);
  assert.equal(cacheada.commits[0].sha, commit.sha);
  assert.deepEqual(cacheada.puntas, valor.puntas);
  assert.equal(lecturas, 1);
  assert.equal(commit.nuevo, true, 'el valor original no se toca');
  m.marcarSucia('commits');
  assert.equal((await leerEn(T0 + 2 * SEGUNDO_MS)).valor.commits.commits[0].nuevo, true, 'releida: otra vez la marca real');
});

test('memoria: con la memoria, un commit nuevo da UN evento COMMIT aunque la corrida se repita (corrida real, fuentes inventadas)', async () => {
  await conTemporal(async (d) => {
    const ahora = Date.now();
    const esc = await montarEscenario(d, { ahoraMs: ahora });
    const deps = dependenciasReales({ config: esc.config, validarFoto, git: crearGit({ entorno: entorno(ahora) }) });
    const memoria = crearMemoriaFuentes();
    const corrida = (ms) => recolectar({ config: esc.config, ahoraMs: ms, deps, registro: memoria.registro });
    const comits = () => JSON.parse(fs.readFileSync(path.join(esc.config.estado, 'estado.json'), 'utf8')).eventos.filter((e) => e.tipo === 'COMMIT').length;
    assert.equal((await corrida(ahora)).ok, true);
    confirmar(esc.rutas.codigo, { archivos: { 'x.txt': 'x' }, mensaje: 'nuevo inventado', ms: ahora + SEGUNDO_MS / 2 });
    fijarRefRemoto(esc.rutas.codigo, 'origin/main', revParse(esc.rutas.codigo, 'HEAD'));
    memoria.marcarSucia('commits');
    for (const segundos of [2, 4, 6, 8]) assert.equal((await corrida(ahora + segundos * SEGUNDO_MS)).ok, true);
    assert.equal(comits(), 1);
  });
});
