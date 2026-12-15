// Candado del residente: port del de `scripts/recolectar.sh` (mkdir con el pid dentro, recuperacion de un
// dueno muerto o vencido con rename atomico). Todo con carpetas temporales e inventadas.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { crearCandado, AVISO_CANDADO_OCUPADO } from '../../recolector/candado.mjs';
import { ESPERA_CANDADO_MS, TOPE_CORRIDA_MS, MARGEN_CANDADO_MS, SEGUNDO_MS } from '../../recolector/constantes.mjs';
import { OPCIONES } from '../../recolector/config.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { montarEscenario } from './apoyo/escenario.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.resolve(AQUI, '../../scripts/recolectar.sh');
const MIO = 4242;
const AJENO = 4343;
const OTRO = 4444;
const T0 = Date.parse('2027-01-15T15:00:00Z');
const NOMBRE_OPCION = {
  '--odin': 'odin', '--bandeja': 'bandeja', '--sesiones-log': 'sesionesLog', '--proyectos': 'proyectos', '--vigia': 'vigia',
  '--repo-codigo': 'repoCodigo', '--repo-gestion': 'repoGestion', '--estado': 'estado', '--entrega': 'entrega',
  '--ejecutables': 'ejecutables', '--plist-web': 'plistWeb',
};
const argvDe = (config) => OPCIONES.flatMap((o) => [o, config[NOMBRE_OPCION[o]]]);

/** Una carpeta de estado inventada y un candado con todo inyectado (sin reloj ni procesos reales). */
function montar(d, { pid = MIO, vivos = [AJENO], reloj = () => T0, dormir } = {}) {
  const estado = path.join(d, 'estado');
  fs.mkdirSync(estado, { mode: 0o700 });
  const dormidas = [];
  const candado = crearCandado({
    estado, pid, reloj, vivo: (p) => vivos.includes(p),
    dormir: dormir ?? (async (ms) => { dormidas.push(ms); }),
  });
  return { estado, candado, ruta: path.join(estado, 'recolector.candado'), dormidas };
}

/** Deja un candado ajeno: carpeta con un pid y una fecha de modificacion. */
function dejarCandado(ruta, { pid, mtimeMs }) {
  fs.mkdirSync(ruta);
  if (pid !== null) fs.writeFileSync(path.join(ruta, 'pid'), `${pid}\n`);
  const fecha = new Date(mtimeMs);
  fs.utimesSync(ruta, fecha, fecha);
}

const pidDe = (ruta) => fs.readFileSync(path.join(ruta, 'pid'), 'utf8').trim();

test('candado: toma el candado libre, con su pid dentro', async () => {
  await conTemporal(async (d) => {
    const m = montar(d);
    assert.deepEqual(await m.candado.tomar(), { ok: true, valor: true });
    assert.ok(fs.statSync(m.ruta).isDirectory());
    assert.equal(pidDe(m.ruta), String(MIO));
    assert.equal(m.candado.esMio(), true);
  });
});

test('candado: ocupado por un dueno vivo no se toma ni se toca', async () => {
  await conTemporal(async (d) => {
    const m = montar(d);
    dejarCandado(m.ruta, { pid: AJENO, mtimeMs: T0 });
    assert.deepEqual(await m.candado.tomar(), { ok: false, codigo: 'OCUPADO' });
    assert.equal(pidDe(m.ruta), String(AJENO));
    assert.equal(m.candado.esMio(), false);
  });
});

test('candado: con un dueno vivo ESPERA cada ESPERA_CANDADO_MS, avisa una sola vez y lo toma al soltarse', async () => {
  await conTemporal(async (d) => {
    const avisos = [];
    const dormidas = [];
    const m = montar(d, {
      dormir: async (ms) => {
        dormidas.push(ms);
        if (dormidas.length === 3) fs.rmSync(path.join(d, 'estado', 'recolector.candado'), { recursive: true });
      },
    });
    dejarCandado(m.ruta, { pid: AJENO, mtimeMs: T0 });
    assert.deepEqual(await m.candado.tomarConEspera({ avisar: (l) => avisos.push(l) }), { ok: true, valor: true });
    assert.deepEqual(dormidas, [ESPERA_CANDADO_MS, ESPERA_CANDADO_MS, ESPERA_CANDADO_MS]);
    assert.equal(ESPERA_CANDADO_MS, 5 * SEGUNDO_MS);
    assert.deepEqual(avisos, [AVISO_CANDADO_OCUPADO]);
    assert.equal(pidDe(m.ruta), String(MIO));
  });
});

test('candado: si el dueno guardado es el propio pid (pid reutilizado tras un reinicio) lo trata como propio y lo reclama', async () => {
  await conTemporal(async (d) => {
    const m = montar(d, { vivos: [AJENO, MIO] });
    dejarCandado(m.ruta, { pid: MIO, mtimeMs: T0 });
    assert.equal(m.candado.esMio(), true, 'el pid guardado coincide con el propio');
    assert.deepEqual(await m.candado.tomar(), { ok: true, valor: true });
    assert.equal(pidDe(m.ruta), String(MIO));
    assert.equal(m.candado.esMio(), true);
    assert.deepEqual(fs.readdirSync(m.estado), ['recolector.candado'], 'sin restos .vencido');
    assert.deepEqual(m.candado.renovar(), { ok: true, valor: true });
  });
});

test('candado: el pid propio no abre la puerta a un dueno ajeno vivo (sigue ocupado)', async () => {
  await conTemporal(async (d) => {
    const m = montar(d, { vivos: [AJENO, MIO] });
    dejarCandado(m.ruta, { pid: AJENO, mtimeMs: T0 });
    assert.deepEqual(await m.candado.tomar(), { ok: false, codigo: 'OCUPADO' });
    assert.equal(pidDe(m.ruta), String(AJENO));
  });
});

test('candado: un dueno muerto se recupera y no deja candados .vencido', async () => {
  await conTemporal(async (d) => {
    const m = montar(d);
    dejarCandado(m.ruta, { pid: OTRO, mtimeMs: T0 });
    assert.deepEqual(await m.candado.tomar(), { ok: true, valor: true });
    assert.equal(pidDe(m.ruta), String(MIO));
    assert.deepEqual(fs.readdirSync(m.estado), ['recolector.candado']);
  });
});

test('candado: un dueno vivo pero mas viejo que el tope mas el margen se da por vencido (el pid pudo reutilizarse)', async () => {
  await conTemporal(async (d) => {
    const vencimiento = TOPE_CORRIDA_MS + MARGEN_CANDADO_MS;
    const justo = montar(d, { reloj: () => T0 + vencimiento });
    dejarCandado(justo.ruta, { pid: AJENO, mtimeMs: T0 });
    assert.deepEqual(await justo.candado.tomar(), { ok: false, codigo: 'OCUPADO' }, 'en el limite exacto todavia no vence');
    const pasado = crearCandado({
      estado: justo.estado, pid: MIO, reloj: () => T0 + vencimiento + SEGUNDO_MS, vivo: () => true, dormir: async () => {},
    });
    assert.deepEqual(await pasado.tomar(), { ok: true, valor: true });
    assert.equal(pidDe(justo.ruta), String(MIO));
  });
});

test('candado: sin pid legible espera un segundo y relee; si sigue sin pid y es joven no lo reclama', async () => {
  await conTemporal(async (d) => {
    const m = montar(d);
    dejarCandado(m.ruta, { pid: null, mtimeMs: T0 });
    assert.deepEqual(await m.candado.tomar(), { ok: false, codigo: 'OCUPADO' });
    assert.deepEqual(m.dormidas, [SEGUNDO_MS]);
    assert.ok(fs.existsSync(m.ruta));
  });
});

test('candado: sin pid legible y mas viejo que el vencimiento se reclama', async () => {
  await conTemporal(async (d) => {
    const m = montar(d, { reloj: () => T0 + TOPE_CORRIDA_MS + MARGEN_CANDADO_MS + SEGUNDO_MS });
    dejarCandado(m.ruta, { pid: null, mtimeMs: T0 });
    assert.deepEqual(await m.candado.tomar(), { ok: true, valor: true });
    assert.equal(pidDe(m.ruta), String(MIO));
  });
});

test('candado: el pid con basura no cuenta como pid (se lee como ausente)', async () => {
  await conTemporal(async (d) => {
    const m = montar(d);
    dejarCandado(m.ruta, { pid: null, mtimeMs: T0 });
    fs.writeFileSync(path.join(m.ruta, 'pid'), '4343; rm -rf\n');
    fs.utimesSync(m.ruta, new Date(T0), new Date(T0));
    assert.deepEqual(await m.candado.tomar(), { ok: false, codigo: 'OCUPADO' });
    assert.ok(fs.existsSync(m.ruta));
  });
});

test('candado: dos arranques sobre el mismo candado muerto, solo uno lo consigue', async () => {
  await conTemporal(async (d) => {
    const a = montar(d, { pid: MIO, vivos: [MIO, 5151] });
    const b = crearCandado({ estado: a.estado, pid: 5151, reloj: () => T0, vivo: (p) => p === MIO || p === 5151, dormir: async () => {} });
    dejarCandado(a.ruta, { pid: OTRO, mtimeMs: T0 });
    const [ra, rb] = await Promise.all([a.candado.tomar(), b.tomar()]);
    assert.equal([ra, rb].filter((r) => r.ok).length, 1);
    assert.equal(a.candado.esMio() !== b.esMio(), true);
    assert.deepEqual(fs.readdirSync(a.estado), ['recolector.candado']);
  });
});

test('candado: renovar le hace utimes (si no, recolectar.sh lo daria por vencido a los 300 s)', async () => {
  await conTemporal(async (d) => {
    const ahora = T0 + 7 * SEGUNDO_MS;
    const m = montar(d, { reloj: () => ahora });
    await m.candado.tomar();
    const viejo = new Date(T0 - TOPE_CORRIDA_MS);
    fs.utimesSync(m.ruta, viejo, viejo);
    assert.deepEqual(m.candado.renovar(), { ok: true, valor: true });
    assert.ok(Math.abs(fs.statSync(m.ruta).mtimeMs - ahora) < 2 * SEGUNDO_MS);
  });
});

test('candado: renovar con un candado que ya no es suyo avisa PERDIDO y no lo toca; sin candado, tambien', async () => {
  await conTemporal(async (d) => {
    const m = montar(d);
    await m.candado.tomar();
    fs.writeFileSync(path.join(m.ruta, 'pid'), `${AJENO}\n`);
    const antes = fs.statSync(m.ruta).mtimeMs;
    assert.deepEqual(m.candado.renovar(), { ok: false, codigo: 'PERDIDO' });
    assert.equal(fs.statSync(m.ruta).mtimeMs, antes);
    fs.rmSync(m.ruta, { recursive: true });
    assert.deepEqual(m.candado.renovar(), { ok: false, codigo: 'PERDIDO' });
  });
});

test('candado: liberar borra el candado solo si el pid es el suyo', async () => {
  await conTemporal(async (d) => {
    const m = montar(d);
    await m.candado.tomar();
    fs.writeFileSync(path.join(m.ruta, 'pid'), `${AJENO}\n`);
    assert.deepEqual(m.candado.liberar(), { ok: false, codigo: 'AJENO' });
    assert.ok(fs.existsSync(m.ruta), 'el candado de otro no se borra');
    fs.writeFileSync(path.join(m.ruta, 'pid'), `${MIO}\n`);
    assert.deepEqual(m.candado.liberar(), { ok: true, valor: true });
    assert.equal(fs.existsSync(m.ruta), false);
    assert.deepEqual(m.candado.liberar(), { ok: false, codigo: 'AJENO' }, 'liberar dos veces no falla ni borra nada');
  });
});

test('candado: sin carpeta de estado no hay candado (ESTADO) y no se crea nada', async () => {
  await conTemporal(async (d) => {
    const candado = crearCandado({ estado: path.join(d, 'no-existe'), pid: MIO, reloj: () => T0, vivo: () => false, dormir: async () => {} });
    assert.deepEqual(await candado.tomar(), { ok: false, codigo: 'ESTADO' });
    assert.deepEqual(fs.readdirSync(d), []);
  });
});

test('candado: con el candado del residente tomado, recolectar.sh REAL sale con 2 y foto.json queda igual', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d, { ahoraMs: Date.now() });
    const propio = crearCandado({ estado: esc.rutas.estado, pid: process.pid });
    assert.deepEqual(await propio.tomar(), { ok: true, valor: true });
    const foto = path.join(esc.rutas.entrega, 'foto.json');
    fs.writeFileSync(foto, '{"esquema":"cerebro-2","inventada":true}\n', { mode: 0o600 });
    const antes = fs.readFileSync(foto);
    const corrida = () => new Promise((resolver) => {
      const env = { PATH: process.env.PATH, HOME: d, CEREBRO_NODE: process.execPath };
      const hijo = execFile('/bin/bash', [SCRIPT, ...argvDe(esc.config)], { env }, (err, stdout) => resolver({ codigo: err ? err.code : 0, stdout }));
      hijo.stdin.end();
    });
    const ocupado = await corrida();
    assert.equal(ocupado.codigo, 2);
    assert.equal(ocupado.stdout, '', 'sale sin avisar');
    assert.deepEqual(fs.readFileSync(foto), antes);
    assert.deepEqual(fs.readdirSync(esc.rutas.entrega), ['foto.json']);
    assert.equal(pidDe(path.join(esc.rutas.estado, 'recolector.candado')), String(process.pid), 'el candado sigue siendo del residente');
    // Control: soltado el candado, el mismo script corre de verdad (la prueba no es vacia).
    assert.deepEqual(propio.liberar(), { ok: true, valor: true });
    const libre = await corrida();
    assert.equal(libre.codigo, 0);
    assert.notDeepEqual(fs.readFileSync(foto), antes);
  });
});
