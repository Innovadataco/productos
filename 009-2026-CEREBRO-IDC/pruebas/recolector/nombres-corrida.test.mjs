// Corrida completa inventada con direcciones: foto, log y sesiones.json (cerebro-nombres, condiciones de la Fabrica).
// Ni las direcciones ni los ids son reales; todo vive en carpetas temporales.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { recolectar, dependenciasReales } from '../../recolector/recolectar.mjs';
import { crearGit } from '../../recolector/git.mjs';
import { MINUTO_MS } from '../../recolector/constantes.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { entorno } from './apoyo/repo-git.mjs';
import { validarFoto as simulado } from './apoyo/validar-simulado.mjs';
import { montarEscenario, AHORA } from './apoyo/escenario.mjs';
import { asistente, herramienta, entranteCon } from './apoyo/transcripcion.mjs';
import { plantarClave } from './apoyo/clave.mjs';

const git = crearGit({ entorno: entorno(AHORA) });
const DIR = 'uds:/tmp/cc-socks/12345.sock';
const DIR_MALA = 'uds:/tmp/cc-socks/../a.sock';
const LOCAL = 'local_inventado_zz9';
const ROL_LOG = ['2027-01-15 09:00:00 ROL s-fab fabrica_cerebro', '2027-01-15 09:00:00 ROL s-rec desarrollo_cerebro'];

const escenario = (d, extra = []) => montarEscenario(d, {
  sesionesLog: ROL_LOG,
  transcripciones: [
    { id: 's-fab', edadMin: 1, lineas: [asistente('s-fab', AHORA - 2 * MINUTO_MS, [herramienta('SendMessage', { to: DIR, message: 'informe de A' })])] },
    {
      id: 's-rec', edadMin: 1,
      lineas: [
        entranteCon('s-rec', AHORA - 5 * MINUTO_MS, 'aviso de B', { from: DIR, 'from-session': LOCAL, 'from-name': 'Líder Fabrica' }),
        entranteCon('s-rec', AHORA - 4 * MINUTO_MS, 'aviso malo', { from: DIR_MALA, 'from-session': LOCAL, 'from-name': 'Líder Fabrica' }),
        ...extra,
      ],
    },
  ],
});

/** Corre `recolectar` capturando todo lo que se escribe a stderr y todo lo que llega a un `registrar` de prueba. */
async function correr(esc, ahoraMs = esc.ahoraMs) {
  const log = [];
  const original = process.stderr.write;
  process.stderr.write = (c, ...resto) => { log.push(String(c)); return typeof resto.at(-1) === 'function' ? resto.at(-1)() : true; };
  try {
    const base = dependenciasReales({ config: esc.config, validarFoto: simulado, git });
    const r = await recolectar({ config: esc.config, ahoraMs, deps: base });
    return { r, log: log.join('') };
  } finally {
    process.stderr.write = original;
  }
}
const foto = (esc) => fs.readFileSync(path.join(esc.rutas.entrega, 'foto.json'), 'utf8');
const sesiones = (esc) => JSON.parse(fs.readFileSync(path.join(esc.rutas.estado, 'sesiones.json'), 'utf8'));
const claves = (o) => (o !== null && typeof o === 'object' ? Object.entries(o).flatMap(([k, v]) => [k, ...claves(v)]) : []);

test('corrida: la foto resuelve de y para, y ni ella ni el log llevan la direccion ni el id local_', async () => {
  await conTemporal(async (d) => {
    const esc = await escenario(d);
    const primera = await correr(esc);
    assert.equal(primera.r.ok, true);
    const segunda = await correr(esc, AHORA + MINUTO_MS);
    assert.equal(segunda.r.ok, true);
    const f = JSON.parse(foto(esc));
    const msgs = f.eventos.filter((e) => e.tipo === 'SESION_MSG');
    assert.ok(msgs.some((e) => e.de === 'fabrica_cerebro' && e.para === 'lider'), 'el enviado a la direccion sale para = lider');
    assert.ok(msgs.some((e) => e.de === 'lider'), 'el recibido sale de = lider');
    for (const prohibido of ['uds:', 'cc-socks', DIR, DIR_MALA, LOCAL, 'local_']) {
      assert.equal(foto(esc).includes(prohibido), false, `foto: ${prohibido}`);
      assert.equal(primera.log.includes(prohibido), false, `log 1: ${prohibido}`);
      assert.equal(segunda.log.includes(prohibido), false, `log 2: ${prohibido}`);
    }
  });
});

test('corrida: sesiones.json guarda deDireccion solo si el formato es bueno (si no, null) y no guarda la tabla direccion->rol', async () => {
  await conTemporal(async (d) => {
    const esc = await escenario(d);
    assert.equal((await correr(esc)).r.ok, true);
    const g = sesiones(esc);
    const bueno = g.mensajes.find((m) => m.ms === AHORA - 5 * MINUTO_MS);
    const malo = g.mensajes.find((m) => m.ms === AHORA - 4 * MINUTO_MS);
    assert.equal(bueno.deDireccion, DIR);
    assert.equal(malo.deDireccion, null, 'con formato malo se guarda sin direccion');
    assert.equal(JSON.stringify(malo).includes('..'), false, 'ni la direccion cruda');
    assert.equal(JSON.stringify(g.mensajes).includes('aviso'), false, 'ni el texto de los mensajes');
    assert.deepEqual(Object.keys(g).sort(), ['archivos', 'llamadas', 'mensajes', 'nombres', 'sesiones', 'version']);
    const todas = claves(g.sesiones).concat(claves(g.nombres), Object.keys(g));
    assert.equal(todas.some((k) => k.startsWith('uds:')), false, 'ninguna clave es una direccion (no hay tabla)');
    assert.equal(g.version, 3);
  });
});

test('corrida: sesiones.json se crea con modo 600', async () => {
  await conTemporal(async (d) => {
    const esc = await escenario(d);
    assert.equal((await correr(esc)).r.ok, true);
    assert.equal(fs.statSync(path.join(esc.rutas.estado, 'sesiones.json')).mode & 0o777, 0o600);
  });
});

test('corrida: un sesiones.json de version 1 se descarta con aviso, se rehace en version 3 con modo 600 y la corrida entrega', async () => {
  await conTemporal(async (d) => {
    const esc = await escenario(d);
    const archivo = path.join(esc.rutas.estado, 'sesiones.json');
    plantarClave(esc.rutas.estado);
    fs.writeFileSync(archivo, JSON.stringify({ version: 1, archivos: {}, sesiones: {}, mensajes: [], llamadas: [], nombres: {} }), { mode: 0o644 });
    fs.chmodSync(archivo, 0o644);
    const { r, log } = await correr(esc);
    assert.equal(r.ok, true);
    assert.ok(fs.existsSync(path.join(esc.rutas.entrega, 'foto.json')), 'entrega igual');
    assert.match(log, /sesiones\.json/, 'avisa en el log');
    assert.match(log, /versi/i, 'el aviso dice que es por la version');
    assert.equal(sesiones(esc).version, 3);
    assert.equal(fs.statSync(archivo).mode & 0o777, 0o600);
  });
});
