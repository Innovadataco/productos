// Un envio es UNA flecha (cerebro-envios): el mismo `tool_use` visto en dos archivos o en dos lineas del mismo
// mensaje no se cuenta dos veces, y dos envios legitimos iguales (otro id, o mas de 10 s) siguen siendo dos.
// Todo inventado. El id del `tool_use` nunca sale a la foto ni al log.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { estadoInicial, aplicarLineas, contenidoDe } from '../../recolector/sesiones-incremental.mjs';
import { eventosSesion } from '../../recolector/derivar.mjs';
import { recolectar, dependenciasReales } from '../../recolector/recolectar.mjs';
import { crearGit } from '../../recolector/git.mjs';
import { MINUTO_MS } from '../../recolector/constantes.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { entorno } from './apoyo/repo-git.mjs';
import { validarFoto as simulado } from './apoyo/validar-simulado.mjs';
import { montarEscenario, AHORA as AHORA_ESC } from './apoyo/escenario.mjs';
import { asistente, herramienta, entranteCon } from './apoyo/transcripcion.mjs';

const AHORA = Date.parse('2026-12-17T15:20:00Z');
const MIN = 60 * 1000;
const SEG = 1000;
const ROLES = new Map([['s-lider', 'lider'], ['s-lider-b', 'lider'], ['s-dev', 'desarrollo_cerebro']]);
const contenido = (lineas) => contenidoDe(aplicarLineas(estadoInicial(), lineas, { ahoraMs: AHORA }), { roles: ROLES, ahoraMs: AHORA });
const flechas = (c) => eventosSesion({ mensajes: c.mensajes, acciones: {} }).filter((e) => e.tipo === 'SESION_MSG');
const envio = (sesion, ms, idUso, to = 'Desarrollo Cerebro', message = 'tarea inventada') => asistente(sesion, ms, [herramienta('SendMessage', { to, message }, idUso)]);
const ID_A = 'toolu_envio_a';
const ID_B = 'toolu_envio_b';

test('envios: el mismo tool_use.id en dos transcripciones es una flecha', () => {
  const f = flechas(contenido([envio('s-lider', AHORA - 5 * MIN, ID_A), envio('s-lider-b', AHORA - 5 * MIN + 40 * SEG, ID_A)]));
  assert.equal(f.length, 1);
});

test('envios: dos lineas del mismo mensaje con ms distinto y el mismo tool_use.id son una flecha', () => {
  const f = flechas(contenido([envio('s-lider', AHORA - 5 * MIN, ID_A), envio('s-lider', AHORA - 5 * MIN + 3 * MIN, ID_A)]));
  assert.equal(f.length, 1);
});

test('envios: sin id, dos iguales del mismo remitente a 10 s o menos son una; a mas de 10 s son dos', () => {
  const sinId = (ms) => JSON.stringify({ type: 'assistant', sessionId: 's-lider', timestamp: new Date(ms).toISOString(), message: { role: 'assistant', content: [{ type: 'tool_use', name: 'SendMessage', input: { to: 'Desarrollo Cerebro', message: 'tarea inventada' } }] } });
  assert.equal(flechas(contenido([sinId(AHORA - 5 * MIN), sinId(AHORA - 5 * MIN + 8 * SEG)])).length, 1);
  assert.equal(flechas(contenido([sinId(AHORA - 5 * MIN), sinId(AHORA - 5 * MIN + 30 * SEG)])).length, 2);
});

test('envios: dos envios legitimos iguales con ids distintos a 30 s son dos, tambien a 5 s', () => {
  assert.equal(flechas(contenido([envio('s-lider', AHORA - 5 * MIN, ID_A), envio('s-lider', AHORA - 5 * MIN + 30 * SEG, ID_B)])).length, 2);
  assert.equal(flechas(contenido([envio('s-lider', AHORA - 5 * MIN, ID_A), envio('s-lider', AHORA - 5 * MIN + 5 * SEG, ID_B)])).length, 2);
});

test('envios: un envio duplicado y su recepcion son una flecha', () => {
  const de = { 'from-name': 'Líder de Fábrica', 'from-session': 'local_zz9' };
  const f = flechas(contenido([
    envio('s-lider', AHORA - 5 * MIN, ID_A), envio('s-lider-b', AHORA - 5 * MIN + 20 * SEG, ID_A),
    entranteCon('s-dev', AHORA - 5 * MIN + 30 * SEG, 'tarea inventada', de),
  ]));
  assert.equal(f.length, 1);
  assert.deepEqual([f[0].de, f[0].para], ['lider', 'desarrollo_cerebro']);
});

test('envios: el id del tool_use se guarda con forma estricta y no llega a los eventos', () => {
  const c = contenido([envio('s-lider', AHORA - MIN, ID_A), envio('s-lider', AHORA - 2 * MIN, 'mal id con espacios y <b>')]);
  assert.equal(JSON.stringify(flechas(c)).includes('toolu_envio'), false);
  const estado = aplicarLineas(estadoInicial(), [envio('s-lider', AHORA - MIN, ID_A), envio('s-lider', AHORA - 2 * MIN, 'mal id con espacios y <b>')], { ahoraMs: AHORA });
  assert.deepEqual(estado.mensajes.map((m) => m.idUso ?? null).sort((a, b) => String(a).localeCompare(String(b))), [null, ID_A]);
});

test('envios: la corrida con recolectar deja una flecha por envio y ningun id en foto.json ni en el log', async () => {
  await conTemporal(async (d) => {
    const ms = AHORA_ESC - 3 * MINUTO_MS;
    const esc = await montarEscenario(d, {
      sesionesLog: ['2027-01-15 09:00:00 ROL s-lider lider'],
      transcripciones: [
        { id: 's-lider', edadMin: 1, lineas: [envio('s-lider', ms, ID_A), envio('s-lider', ms + 2 * MINUTO_MS, ID_B)] },
        { id: 's-lider-b', edadMin: 1, lineas: [envio('s-lider-b', ms + 15 * SEG, ID_A)] },
      ],
    });
    const log = [];
    const original = process.stderr.write;
    process.stderr.write = (c, ...resto) => { log.push(String(c)); return typeof resto.at(-1) === 'function' ? resto.at(-1)() : true; };
    try {
      const deps = dependenciasReales({ config: esc.config, validarFoto: simulado, git: crearGit({ entorno: entorno(AHORA_ESC) }) });
      assert.equal((await recolectar({ config: esc.config, ahoraMs: esc.ahoraMs, deps })).ok, true);
    } finally {
      process.stderr.write = original;
    }
    const fotoTexto = fs.readFileSync(path.join(esc.rutas.entrega, 'foto.json'), 'utf8');
    assert.equal(JSON.parse(fotoTexto).eventos.filter((e) => e.tipo === 'SESION_MSG').length, 2);
    for (const id of [ID_A, ID_B]) {
      assert.equal(fotoTexto.includes(id), false);
      assert.equal(log.join('').includes(id), false);
    }
  });
});

test('envios: un sesiones.json viejo sin idUso carga igual, y uno con idUso de forma mala se descarta y se relee limpio', async () => {
  await conTemporal(async (d) => {
    const ms = AHORA_ESC - 3 * MINUTO_MS;
    const esc = await montarEscenario(d, {
      sesionesLog: ['2027-01-15 09:00:00 ROL s-lider lider'],
      transcripciones: [{ id: 's-lider', edadMin: 1, lineas: [envio('s-lider', ms, ID_A), envio('s-lider', ms + 2 * MINUTO_MS, ID_B)] }],
    });
    const deps = () => dependenciasReales({ config: esc.config, validarFoto: simulado, git: crearGit({ entorno: entorno(AHORA_ESC) }) });
    const correr = async () => assert.equal((await recolectar({ config: esc.config, ahoraMs: esc.ahoraMs, deps: deps() })).ok, true);
    const ruta = path.join(esc.rutas.estado, 'sesiones.json');
    const nFlechas = () => JSON.parse(fs.readFileSync(path.join(esc.rutas.entrega, 'foto.json'), 'utf8')).eventos.filter((e) => e.tipo === 'SESION_MSG').length;
    await correr();
    const g = JSON.parse(fs.readFileSync(ruta, 'utf8'));
    assert.deepEqual(g.mensajes.map((m) => m.idUso).sort(), [ID_A, ID_B]);
    fs.writeFileSync(ruta, JSON.stringify({ ...g, mensajes: g.mensajes.map(({ idUso, ...resto }) => resto) }), { mode: 0o600 });
    await correr();
    assert.equal(nFlechas(), 2);
    fs.writeFileSync(ruta, JSON.stringify({ ...g, mensajes: g.mensajes.map((m) => ({ ...m, idUso: 'id malo <b>' })) }), { mode: 0o600 });
    await correr();
    assert.equal(nFlechas(), 2);
    assert.equal(fs.readFileSync(ruta, 'utf8').includes('id malo'), false);
  });
});
