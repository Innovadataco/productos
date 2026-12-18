// Revision de seguridad de «sin texto»: las huellas del cuerpo llevan una clave secreta por instalacion (HMAC-SHA256),
// la ficha no lleva el largo, la clave vive aparte en la carpeta de estado (modo 600) y nunca sale; un sesiones.json viejo
// con texto se borra al arrancar; y un `to` largo no sale como nombre. Todo inventado.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fichaDeCuerpo } from '../../recolector/mensajes-sesion.mjs';
import { cargarClaveUnion } from '../../recolector/clave-union.mjs';
import { estadoInicial, aplicarLineas, contenidoDe } from '../../recolector/sesiones-incremental.mjs';
import { recolectar, dependenciasReales } from '../../recolector/recolectar.mjs';
import { crearGit } from '../../recolector/git.mjs';
import { validarFoto } from '../../sitio/esquema/validar.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { entorno } from './apoyo/repo-git.mjs';
import { montarEscenario, AHORA } from './apoyo/escenario.mjs';
import { asistente, enviar, entranteCon } from './apoyo/transcripcion.mjs';

const A = crypto.randomBytes(32).toString('hex');
const B = crypto.randomBytes(32).toString('hex');
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex').slice(0, 16);
const git = crearGit({ entorno: entorno(AHORA) });
const SEG = 10 ** 3;
const MIN = 60 * SEG;

test('la misma frase con la clave A y con la clave B da fichas distintas, y es estable con la misma clave', () => {
  const a = fichaDeCuerpo('hola equipo mundo', { entrante: true, clave: A });
  const b = fichaDeCuerpo('hola equipo mundo', { entrante: true, clave: B });
  assert.notEqual(a.clave, b.clave);
  assert.notDeepEqual(a.prefijos, b.prefijos);
  assert.deepEqual(a, fichaDeCuerpo('hola equipo mundo', { entrante: true, clave: A }));
});

test('una frase adivinada hashada con sha256 sin clave NO coincide con la ficha (cuerpo ni prefijos)', () => {
  for (const frase of ['pong', 'ok', 'hola equipo mundo']) {
    const f = fichaDeCuerpo(frase, { entrante: true, clave: A });
    assert.notEqual(f.clave, sha(frase), frase);
    assert.equal(f.prefijos.includes(sha(frase)), false);
  }
  const larga = fichaDeCuerpo('hola equipo mundo entero', { entrante: true, clave: A });
  assert.equal(larga.prefijos.includes(sha('hola equipo')), false);
  assert.equal(larga.prefijos.includes(sha('hola equipo mundo')), false);
});

test('la ficha no lleva el largo del cuerpo', () => {
  assert.deepEqual(Object.keys(fichaDeCuerpo('hola equipo mundo', { clave: A })), ['clave']);
  assert.deepEqual(Object.keys(fichaDeCuerpo('hola equipo mundo', { entrante: true, clave: A })).sort(), ['clave', 'prefijos']);
});

test('clave ausente: se crea de 32 bytes con modo 600; presente: se reutiliza; corrupta: se crea otra', async () => {
  await conTemporal(async (d) => {
    const estado = path.join(d, 'estado');
    fs.mkdirSync(estado, { mode: 0o700 });
    fs.chmodSync(estado, 0o700);
    const uno = await cargarClaveUnion(estado);
    assert.equal(uno.nueva, true);
    assert.match(uno.clave, /^[0-9a-f]{64}$/);
    assert.equal(fs.statSync(path.join(estado, 'clave-union')).mode & 0o777, 0o600);
    const dos = await cargarClaveUnion(estado);
    assert.deepEqual([dos.clave, dos.nueva], [uno.clave, false]);
    fs.writeFileSync(path.join(estado, 'clave-union'), 'corrupta', { mode: 0o600 });
    const tres = await cargarClaveUnion(estado);
    assert.equal(tres.nueva, true);
    assert.notEqual(tres.clave, uno.clave);
    assert.equal(fs.statSync(path.join(estado, 'clave-union')).mode & 0o777, 0o600);
  });
});

test('una carpeta de estado abierta a otros no recibe la clave', async () => {
  await conTemporal(async (d) => {
    const estado = path.join(d, 'abierta');
    fs.mkdirSync(estado, { mode: 0o755 });
    fs.chmodSync(estado, 0o755);
    assert.equal((await cargarClaveUnion(estado)).clave, null);
    assert.equal(fs.existsSync(path.join(estado, 'clave-union')), false);
  });
});

test('la clave nunca llega a la foto, a la entrega, a sesiones.json, a stdout ni a stderr', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d, {
      sesionesLog: ['2026-12-17 09:00:00 ROL s-lider lider', '2026-12-17 09:00:00 ROL s-fab fabrica_cerebro'],
      transcripciones: [
        { id: 'lider', lineas: [asistente('s-lider', AHORA - 5 * MIN, [enviar('Fábrica Cerebro', 'frase privada inventada uno')])] },
        { id: 'fab', lineas: [entranteCon('s-fab', AHORA - 5 * MIN + 2 * SEG, 'frase privada inventada uno', { 'from-name': 'Líder de Fábrica' })] },
      ],
    });
    const salida = [];
    const orig = [process.stdout.write, process.stderr.write];
    process.stdout.write = (c) => { salida.push(String(c)); return true; };
    process.stderr.write = (c) => { salida.push(String(c)); return true; };
    try {
      assert.equal((await recolectar({ config: esc.config, ahoraMs: AHORA, deps: dependenciasReales({ config: esc.config, validarFoto, git }) })).ok, true);
    } finally {
      [process.stdout.write, process.stderr.write] = orig;
    }
    const clave = fs.readFileSync(path.join(esc.rutas.estado, 'clave-union'), 'utf8').trim();
    assert.match(clave, /^[0-9a-f]{64}$/);
    const lecturas = [salida.join(''), ...fs.readdirSync(esc.rutas.entrega).map((n) => fs.readFileSync(path.join(esc.rutas.entrega, n), 'utf8')),
      fs.readFileSync(path.join(esc.rutas.estado, 'sesiones.json'), 'utf8'), fs.readFileSync(path.join(esc.rutas.estado, 'estado.json'), 'utf8')];
    for (const l of lecturas) assert.equal(l.includes(clave), false);
    const sesiones = JSON.parse(fs.readFileSync(path.join(esc.rutas.estado, 'sesiones.json'), 'utf8'));
    assert.equal(sesiones.mensajes.some((m) => Object.hasOwn(m, 'largo')), false);
    assert.equal(sesiones.mensajes.length >= 2, true);
    // con la misma clave una segunda corrida sigue uniendo (una sola flecha)
    assert.equal((await recolectar({ config: esc.config, ahoraMs: AHORA + MIN, deps: dependenciasReales({ config: esc.config, validarFoto, git }) })).ok, true);
    const foto = JSON.parse(fs.readFileSync(path.join(esc.rutas.entrega, 'foto.json'), 'utf8'));
    assert.equal(foto.eventos.filter((e) => e.tipo === 'SESION_MSG').length, 1);
  });
});

test('migracion: un sesiones.json viejo con texto se BORRA al arrancar, aunque la corrida falle antes de guardar', async () => {
  await conTemporal(async (d) => {
    const estado = path.join(d, 'estado');
    fs.mkdirSync(estado, { mode: 0o700 });
    fs.chmodSync(estado, 0o700);
    const archivo = path.join(estado, 'sesiones.json');
    const viejo = { version: 2, archivos: {}, sesiones: {}, mensajes: [{ ms: 5, texto: 'texto-viejo-inventado', resumen: 'resumen-viejo', entrante: false, sesion: 's' }], llamadas: [], nombres: {} };
    fs.writeFileSync(archivo, JSON.stringify(viejo), { mode: 0o600 });
    const deps = dependenciasReales({ config: { estado, integracionDetalle: false }, validarFoto, git: async () => ({ ok: false }) });
    const orig = process.stderr.write;
    process.stderr.write = () => true;
    try { await deps.leerEstadoSesiones(); } finally { process.stderr.write = orig; }
    assert.equal(fs.existsSync(archivo), false, 'el archivo viejo ya no existe');
    for (const n of fs.readdirSync(estado)) assert.equal(fs.readFileSync(path.join(estado, n), 'utf8').includes('texto-viejo'), false, n);
  });
});

test('una clave nueva descarta el sesiones.json guardado (sus huellas ya no sirven)', async () => {
  await conTemporal(async (d) => {
    const estado = path.join(d, 'estado');
    fs.mkdirSync(estado, { mode: 0o700 });
    fs.chmodSync(estado, 0o700);
    const archivo = path.join(estado, 'sesiones.json');
    fs.writeFileSync(archivo, JSON.stringify({ version: 3, archivos: {}, sesiones: {}, mensajes: [], llamadas: [], nombres: {} }), { mode: 0o600 });
    const deps = dependenciasReales({ config: { estado, integracionDetalle: false }, validarFoto, git: async () => ({ ok: false }) });
    await deps.leerEstadoSesiones();
    assert.equal(fs.existsSync(archivo), false);
  });
});

test('B1: un `to` de mas de 80 caracteres o con controles no sale como nombre: «Sin identificar»', () => {
  const ROLES = new Map([['s-lider', 'lider']]);
  for (const to of ['n'.repeat(81), 'nombre\ncon salto', `${'texto privado '.repeat(10)}`]) {
    const e = aplicarLineas(estadoInicial(), [asistente('s-lider', AHORA - MIN, [enviar(to, 'cuerpo')])], { ahoraMs: AHORA });
    const m = contenidoDe(e, { roles: ROLES, ahoraMs: AHORA }).mensajes;
    assert.equal(m.length, 1);
    assert.equal(m[0].para_nombre, null, 'sin nombre en el evento interno (la foto dice Sin identificar)');
    assert.equal(JSON.stringify(e).includes('texto privado'), false);
  }
});
