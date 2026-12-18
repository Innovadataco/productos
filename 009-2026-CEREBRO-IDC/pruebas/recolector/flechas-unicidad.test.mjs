// Una flecha por mensaje (cerebro-flechas): sin duplicados, SIN texto (privacidad: ni el cuerpo ni el summary) y con el
// destino resuelto aunque `to` sea un id `local_`. Todo inventado: los roles, los ids y los textos no existen.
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
const RETRASO = 90 * SEG;
const ROLES = new Map([['s-lider', 'lider'], ['s-dev', 'desarrollo_cerebro'], ['s-fab', 'fabrica_cerebro']]);
const contenido = (lineas) => contenidoDe(aplicarLineas(estadoInicial(), lineas, { ahoraMs: AHORA }), { roles: ROLES, ahoraMs: AHORA });
const flechas = (c) => eventosSesion({ mensajes: c.mensajes, acciones: {} }).filter((e) => e.tipo === 'SESION_MSG');
const envio = (id, ms, to, message, summary) => asistente(id, ms, [herramienta('SendMessage', { to, message, ...(summary === undefined ? {} : { summary }) })]);
const recibo = (id, ms, cuerpo, atributos) => entranteCon(id, ms, cuerpo, atributos);
const DE_LIDER = { 'from-name': 'Líder de Fábrica', 'from-session': 'local_zz9' };
const DE_DEV = { 'from-name': 'Desarrollo Cerebro', 'from-session': 'local_zz8' };

test('flechas: 3 envios y 3 recepciones con 90 s de retraso son 3 flechas', () => {
  const lineas = [1, 2, 3].flatMap((n) => [
    envio('s-lider', AHORA - (10 - 3 * n) * MIN, 'Desarrollo Cerebro', `tarea ${n} inventada`, `summary ${n}`),
    recibo('s-dev', AHORA - (10 - 3 * n) * MIN + RETRASO, `tarea ${n} inventada`, DE_LIDER),
  ]);
  const f = flechas(contenido(lineas));
  assert.equal(f.length, 3);
  assert.deepEqual(f.map((e) => [e.de, e.para, e.para_nombre]), Array(3).fill(['lider', 'desarrollo_cerebro', 'Desarrollo Cerebro']));
});

test('flechas: la respuesta sale una vez, sin texto ni detalle y sin el summary (en ingles)', () => {
  const cuerpo = 'Listo, quedó hecho.\nSegunda línea del informe.';
  const c = contenido([
    envio('s-dev', AHORA - 5 * MIN, 'local_zz9', cuerpo, 'Done, report attached'),
    recibo('s-lider', AHORA - 5 * MIN + RETRASO, cuerpo, DE_DEV),
  ]);
  const f = flechas(c);
  assert.equal(f.length, 1);
  assert.deepEqual([f[0].texto, f[0].detalle], [null, null]);
  assert.equal(JSON.stringify([c.mensajes, f]).includes('Done, report'), false, 'el summary no llega a los mensajes');
  assert.equal(JSON.stringify([c.mensajes, f]).includes('Listo'), false, 'el cuerpo no llega a los mensajes');
  assert.deepEqual([f[0].de, f[0].para], ['desarrollo_cerebro', 'lider']);
});

test('flechas: caso real, envio con summary en ingles y recepcion en español sin summary, sale una sola flecha sin texto', () => {
  const f = flechas(contenido([
    envio('s-dev', AHORA - 4 * MIN, 'local_zz9', 'Pruebas en verde, sigo con el PR', 'Tests green, continuing with PR'),
    recibo('s-lider', AHORA - 4 * MIN + 2 * SEG, 'Pruebas en verde, sigo con el PR', DE_DEV),
  ]));
  assert.deepEqual(f.map((e) => [e.de, e.para, e.texto]), [['desarrollo_cerebro', 'lider', null]]);
  assert.equal(JSON.stringify(f).includes('Pruebas'), false);
});

test('flechas: el mismo cross-session-message en dos lineas del receptor es una sola flecha', () => {
  const f = flechas(contenido([
    recibo('s-dev', AHORA - 3 * MIN, 'aviso repetido', DE_LIDER),
    recibo('s-dev', AHORA - 3 * MIN + 2 * SEG, 'aviso repetido', DE_LIDER),
  ]));
  assert.equal(f.length, 1);
});

test('flechas: la recepcion repetida junto a un envio emparejado tampoco suma una flecha', () => {
  const f = flechas(contenido([
    envio('s-lider', AHORA - 6 * MIN, 'Desarrollo Cerebro', 'orden inventada'),
    recibo('s-dev', AHORA - 6 * MIN + RETRASO, 'orden inventada', DE_LIDER),
    recibo('s-dev', AHORA - 6 * MIN + RETRASO + 3 * SEG, 'orden inventada', DE_LIDER),
  ]));
  assert.equal(f.length, 1);
});

test('flechas: to=local_ se resuelve por el from-name conocido de esa sesion', () => {
  const f = flechas(contenido([
    recibo('s-fab', AHORA - 9 * MIN, 'hola desde la otra', { 'from-name': 'Líder de Fábrica', 'from-session': 'local_zz5' }),
    envio('s-dev', AHORA - 2 * MIN, 'local_zz5', 'respuesta inventada', 'summary'),
  ]));
  const r = f.find((e) => e.de === 'desarrollo_cerebro');
  assert.deepEqual([r.de, r.para, r.para_nombre], ['desarrollo_cerebro', 'lider', 'Líder de Fábrica']);
  assert.equal(f.length, 2);
});

test('flechas: to=local_ sin nombre conocido da UNA flecha «Sin identificar» y el id no sale', () => {
  const c = contenido([envio('s-dev', AHORA - 2 * MIN, 'local_zz7', 'mensaje sin destino conocido', 'summary')]);
  const f = flechas(c);
  assert.equal(f.length, 1);
  assert.deepEqual([f[0].para, f[0].para_nombre], [null, 'Sin identificar']);
  assert.equal(JSON.stringify([c, f]).includes('local_zz7'), false);
});

test('flechas: dos mensajes iguales separados 20 min son dos flechas, y dos envios iguales juntos son dos', () => {
  const separados = [0, 20].flatMap((m) => [
    envio('s-lider', AHORA - (40 - m) * MIN, 'Desarrollo Cerebro', 'ok'),
    recibo('s-dev', AHORA - (40 - m) * MIN + RETRASO, 'ok', DE_LIDER),
  ]);
  assert.equal(flechas(contenido(separados)).length, 2);
  const juntos = [0, 30].flatMap((s) => [
    envio('s-lider', AHORA - 9 * MIN + s * SEG, 'Desarrollo Cerebro', 'ok'),
    recibo('s-dev', AHORA - 9 * MIN + s * SEG + RETRASO, 'ok', DE_LIDER),
  ]);
  assert.equal(flechas(contenido(juntos)).length, 2);
});

test('flechas: una recepcion con el cuerpo escapado se une con su envio (una flecha) y ningun cuerpo sale', () => {
  const f = flechas(contenido([
    envio('s-lider', AHORA - 5 * MIN, 'Desarrollo Cerebro', 'usa <b> & «x» con local_abcdef12'),
    recibo('s-dev', AHORA - 5 * MIN + RETRASO, 'usa &lt;b&gt; &amp; «x» con local_abcdef12', DE_LIDER),
  ]));
  assert.equal(f.length, 1);
  assert.deepEqual([f[0].texto, f[0].detalle], [null, null]);
  const sola = flechas(contenido([recibo('s-dev', AHORA - MIN, '&lt;local_abcdef12&gt; &amp;&amp; fin', DE_LIDER)]));
  assert.equal(sola.length, 1);
  assert.equal(JSON.stringify([f, sola]).includes('local_abcdef12'), false);
  assert.equal(JSON.stringify([f, sola]).includes('fin'), false);
});

test('flechas: el local_ no llega a foto.json, a sesiones.json de salida ni al log, y la foto es valida', async () => {
  await conTemporal(async (d) => {
    const lineasDev = [envio('s-dev', AHORA_ESC - 3 * MINUTO_MS, 'local_zz7', 'informe sin destino', 'summary')];
    const esc = await montarEscenario(d, {
      sesionesLog: ['2027-01-15 09:00:00 ROL s-dev desarrollo_cerebro'],
      transcripciones: [{ id: 's-dev', edadMin: 1, lineas: lineasDev }],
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
    assert.equal(fotoTexto.includes('local_'), false);
    assert.equal(log.join('').includes('local_'), false);
    assert.equal(simulado(fotoTexto).ok, true);
    const msg = JSON.parse(fotoTexto).eventos.filter((e) => e.tipo === 'SESION_MSG');
    assert.deepEqual(msg.map((e) => [e.texto, e.detalle, e.para_nombre]), [[null, null, 'Sin identificar']]);
    assert.equal(fotoTexto.includes('informe sin destino'), false);
  });
});
