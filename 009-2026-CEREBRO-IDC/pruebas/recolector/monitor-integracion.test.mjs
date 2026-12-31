// Monitor de trabajo, de punta a punta con fuentes inventadas en carpetas temporales: la compuerta del monitor,
// la entrega de monitor.json, el aviso fijo de una falla, la foto sin cambios y la escritura por contenido del residente.
import test from 'node:test';
import { SIN_RSS } from './apoyo/sin-rss.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { recolectar, dependenciasReales } from '../../recolector/recolectar.mjs';
import { compuertaMonitor } from '../../recolector/compuerta-monitor.mjs';
import { entregar } from '../../recolector/entrega.mjs';
import { leerConfig, OPCIONES } from '../../recolector/config.mjs';
import { ejecutarPrograma } from '../../recolector/residente.mjs';
import { crearGit } from '../../recolector/git.mjs';
import { validarMonitor } from '../../sitio/esquema/validar-monitor.mjs';
import { leerTablero } from '../../recolector/fuente-tablero.mjs';
import { MINUTO_MS, SEGUNDO_MS, LATIDO_FOTO_MS } from '../../recolector/constantes.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { entorno } from './apoyo/repo-git.mjs';
import { validarFoto } from './apoyo/validar-simulado.mjs';
import { montarEscenario, AHORA } from './apoyo/escenario.mjs';
import { crearRelojFalso } from './apoyo/reloj-falso.mjs';
import { asistente, herramienta } from './apoyo/transcripcion.mjs';
import { crearContadorTokens, TOKENS_CALCULANDO } from '../../recolector/tokens.mjs';
import { T0, OK } from './apoyo/montaje-bucle.mjs';

const hasta = async (cond, limiteMs = 3 * SEGUNDO_MS) => {
  const fin = Date.now() + limiteMs;
  while (!cond() && Date.now() < fin) await new Promise((r) => { setTimeout(r, 10); });
  return cond();
};

const git = crearGit({ entorno: entorno(AHORA) });
const RUTA_009 = '/x/009-2026-CEREBRO-IDC/recolector/a.mjs';
/** Marca de decision INVENTADA, la que llega por `--marca-decide`: la expresion vieja («· DECIDE» + mayusculas) no la reconoce. */
const MARCA = '\u00b7 DECIDE Junta Ficticia';
const BANDEJA_1 = `# BANDEJA\n\n- [ ] **Para Líder de Fábrica · 15-01 09:30** Titulo inventado local_abcdef123456 ${MARCA}\n  Cuerpo privado inventado\n- [ ] **Para Líder de Fábrica · 15-01 09:31** Otro titulo inventado · DECIDE OTRA\n  Cuerpo privado dos\n`;

/** Un escenario con un rol de Cerebro trabajando, un commit en la carpeta de 009 y un item de BANDEJA. */
const escenario = (d) => montarEscenario(d, {
  ahoraMs: AHORA,
  historial: [{ texto: BANDEJA_1, ms: AHORA - 20 * MINUTO_MS }],
  sesionesLog: ['2027-01-15 09:00:00 ROL s-dev desarrollo_cerebro'],
  transcripciones: [{
    id: 's-dev', edadMin: 1, lineas: [
      asistente('s-dev', AHORA - 3 * MINUTO_MS, [herramienta('Agent', { subagent_type: 'planner' })]),
      asistente('s-dev', AHORA - MINUTO_MS, [herramienta('Edit', { file_path: RUTA_009 })]),
    ],
  }],
  commitsCodigo: [{ archivos: { '009-2026-CEREBRO-IDC/x.txt': 'x' }, ms: AHORA - 10 * MINUTO_MS, mensaje: 'cambio inventado de cerebro' }],
});

/** Todos los archivos bajo una carpeta, como texto. */
function textoDe(dir) {
  return fs.readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile()).map((e) => fs.readFileSync(path.join(e.parentPath ?? e.path, e.name), 'utf8')).join('\n');
}

/** Sin depender de la maquina: `plutil` solo existe en macOS, asi que los despliegues se inyectan (vacios). */
const SIN_DESPLIEGUES = () => async () => ({ ok: true, valor: [] });
/** El despliegue ACTIVO de [009] inyectado (la carpeta del plist del recolector), mas viejo que el commit del escenario: sin el, la etapa de [009] es SIN_DATO. */
const HACE_ACTIVO_MIN = 137;
const ACTIVO = () => async () => ({ ok: true, valor: { ms: AHORA - HACE_ACTIVO_MIN * MINUTO_MS, producto: 'cerebro', sha12: '3c9e7a1d5b42' } });

async function correr(d, { quitarMonitor = false, ajustar = (deps) => deps, marca = undefined } = {}) {
  const esc = await escenario(d);
  fs.writeFileSync(esc.config.bandeja, BANDEJA_1);
  const avisos = [];
  // con marca, la configuracion sale de `leerConfig` con la opcion `--marca-decide` (el camino real hasta las dependencias)
  const config = marca === undefined ? esc.config : { ...esc.config, marcaDecide: leerConfig(ARGV(esc.config, ['--marca-decide', marca])).valor.marcaDecide };
  const base = { ...dependenciasReales({ config, validarFoto, git, registrar: (l) => avisos.push(l) }), leerDespliegues: SIN_DESPLIEGUES(), leerDespliegueActivo: ACTIVO() };
  const deps = ajustar(quitarMonitor ? { ...base, entregarMonitor: undefined } : base);
  const r = await recolectar({ config, ahoraMs: AHORA, deps });
  return { esc, r, avisos, foto: path.join(esc.rutas.entrega, 'foto.json'), monitor: path.join(esc.rutas.entrega, 'monitor.json') };
}

test('entrega: monitor.json por nombre de la lista cerrada, en modo 600; foto.json por omision; otro nombre se rechaza', async () => {
  await conTemporal(async (d) => {
    const dir = path.join(d, 'entrega');
    fs.mkdirSync(dir, { mode: 0o750 });
    const bytes = Buffer.from('{"a":1}\n');
    assert.deepEqual({ ...(await entregar({ dir, bytes, nombre: 'monitor.json' })) }, { ok: true, valor: true });
    assert.equal(fs.statSync(path.join(dir, 'monitor.json')).mode & 0o777, 0o600);
    assert.equal((await entregar({ dir, bytes })).ok, true);
    assert.deepEqual(fs.readdirSync(dir).sort(), ['foto.json', 'monitor.json']);
    for (const malo of ['estado.json', '../x.json', 'foto.json ', '', null, 'MONITOR.json']) {
      assert.deepEqual({ ...(await entregar({ dir, bytes, nombre: malo })) }, { ok: false, codigo: 'ENTREGA' }, String(malo));
    }
    assert.deepEqual(fs.readdirSync(dir).sort(), ['foto.json', 'monitor.json']);
  });
});

test('entrega: cada nombre limpia solo sus temporales huerfanos', async () => {
  await conTemporal(async (d) => {
    const dir = path.join(d, 'entrega');
    fs.mkdirSync(dir, { mode: 0o750 });
    fs.writeFileSync(path.join(dir, '.monitor.json.tmp-111'), 'x');
    fs.writeFileSync(path.join(dir, '.foto.json.tmp-222'), 'x');
    await entregar({ dir, bytes: Buffer.from('{}\n'), nombre: 'monitor.json' });
    assert.deepEqual(fs.readdirSync(dir).sort(), ['.foto.json.tmp-222', 'monitor.json']);
  });
});

const ARGV = (esc, extra = []) => [
  '--odin', esc.odin, '--bandeja', esc.bandeja, '--sesiones-log', esc.sesionesLog, '--proyectos', esc.proyectos, '--vigia', esc.vigia,
  '--repo-codigo', esc.repoCodigo, '--repo-gestion', esc.repoGestion, '--estado', esc.estado, '--entrega', esc.entrega,
  '--ejecutables', esc.ejecutables, '--plist-web', esc.plistWeb, ...extra,
];

test('config: --tablero es opcional (no cambia la lista obligatoria), absoluto y una sola vez', async () => {
  await conTemporal(async (d) => {
    const { config } = await montarEscenario(d, { ahoraMs: AHORA });
    const sin = leerConfig(ARGV(config));
    assert.equal(sin.ok, true);
    assert.equal(Object.hasOwn(sin.valor, 'tablero'), false, 'sin la opcion no hay clave');
    assert.equal(OPCIONES.includes('--tablero'), false);
    const con = leerConfig(ARGV(config, ['--tablero', '/x/TABLERO.md']));
    assert.equal(con.valor.tablero, '/x/TABLERO.md');
    for (const malo of [['--tablero', 'relativo.md'], ['--tablero', '/x/a/../b.md'], ['--tablero', '/x/a.md', '--tablero', '/x/b.md'], ['--tablero']]) {
      assert.deepEqual({ ...leerConfig(ARGV(config, malo)) }, { ok: false, codigo: 'CONFIG' }, JSON.stringify(malo));
    }
  });
});

test('punta a punta CON --marca-decide: la marca llega hasta monitor.json (cuenta solo lo suyo, y el item con la forma vieja no cuenta)', async () => {
  await conTemporal(async (d) => {
    const { r, monitor, avisos } = await correr(d, { marca: MARCA });
    assert.equal(r.ok, true);
    assert.deepEqual(avisos, []);
    assert.equal(fs.statSync(monitor).mode & 0o777, 0o600);
    const texto = fs.readFileSync(monitor, 'utf8');
    const v = validarMonitor(texto);
    assert.equal(v.ok, true, v.codigo);
    const p = v.monitor.proyectos.find((x) => x.id === '009');
    assert.deepEqual([p.estado, p.etapa, p.ahora.rol, p.ahora.herramienta, p.ahora.origen], ['EN_CURSO', { valor: 'INTEGRA', origen: 'dato', hace_min: 10 }, 'Desarrollo Cerebro', 'Edit', 'dato']);
    assert.deepEqual(v.monitor.contadores, { trabajando: 1, trabajando_roles: ['Desarrollo Cerebro'], en_revision: 0, decide_direccion: 1, agentes: 1 });
    assert.ok(v.monitor.eventos.some((e) => e.tipo === 'COMMIT' && e.proyecto === '009'));
    assert.ok(v.monitor.eventos.some((e) => e.tipo === 'DECISION' && e.titulo === null), 'la decision sale sin titulo');
    assert.deepEqual(v.monitor.eventos.filter((e) => e.tipo === 'DECISION').length, 1);
    for (const crudo of ['local_abcdef', 'Cuerpo privado', 'recolector/a.mjs', 'cc-socks']) assert.ok(!texto.includes(crudo), crudo);
  });
});

test('punta a punta SIN --marca-decide: DECIDE sale null (nunca 0), ningun evento DECISION, y el resto del monitor igual', async () => {
  await conTemporal(async (d) => {
    const { r, monitor, avisos } = await correr(d);
    assert.equal(r.ok, true);
    assert.deepEqual(avisos, []);
    const texto = fs.readFileSync(monitor, 'utf8');
    const v = validarMonitor(texto);
    assert.equal(v.ok, true, v.codigo);
    assert.deepEqual(v.monitor.contadores, { trabajando: 1, trabajando_roles: ['Desarrollo Cerebro'], en_revision: 0, decide_direccion: null, agentes: 1 });
    assert.equal(v.monitor.eventos.some((e) => e.tipo === 'DECISION'), false);
    assert.equal(JSON.parse(texto).esquema, 'monitor-6');
    assert.equal(JSON.parse(texto).tokens, null, 'sin lector de tokens (corrida de una vez): sin dato');
    assert.ok(v.monitor.eventos.some((e) => e.tipo === 'COMMIT' && e.proyecto === '009'));
  });
});

test('la marca llega por dependenciasReales a la compuerta: otra marca cuenta lo suyo y una marca que ningun titulo lleva cuenta 0 (no null)', async () => {
  await conTemporal(async (d) => {
    const otra = await correr(d, { marca: '\u00b7 DECIDE OTRA' });
    assert.equal(validarMonitor(fs.readFileSync(otra.monitor, 'utf8')).monitor.contadores.decide_direccion, 1);
  });
  await conTemporal(async (d) => {
    const ninguna = await correr(d, { marca: '\u00b7 DECIDE Sin Coincidencia' });
    const v = validarMonitor(fs.readFileSync(ninguna.monitor, 'utf8'));
    assert.equal(v.monitor.contadores.decide_direccion, 0);
    assert.equal(v.monitor.eventos.some((e) => e.tipo === 'DECISION'), false);
  });
});

test('el valor de --marca-decide no sale en el log, en el estado, en el historial ni en monitor.json cuando ningun titulo lo lleva', async () => {
  await conTemporal(async (d) => {
    const secreta = '\u00b7 DECIDE Marca Secreta Inventada';
    const x = await correr(d, { marca: secreta });
    assert.equal(x.r.ok, true);
    const mundo = [x.avisos.join('\n'), JSON.stringify(x.r), textoDe(x.esc.rutas.estado), fs.readFileSync(x.monitor, 'utf8')].join('\n');
    for (const fragmento of ['Marca Secreta', 'DECIDE Marca']) assert.equal(mundo.includes(fragmento), false, fragmento);
    assert.equal(validarMonitor(fs.readFileSync(x.monitor, 'utf8')).monitor.contadores.decide_direccion, 0);
  });
});

test('con un titulo que lleva la marca: ni el log ni la salida ni estado.json la repiten (solo el titulo del evento, como cualquier otro titulo)', async () => {
  await conTemporal(async (d) => {
    const x = await correr(d, { marca: MARCA });
    assert.equal(x.avisos.join('\n').includes('Junta Ficticia'), false);
    assert.equal(JSON.stringify(x.r).includes('Junta Ficticia'), false);
    const estado = fs.readFileSync(path.join(x.esc.rutas.estado, 'estado.json'), 'utf8');
    assert.equal(estado.includes('Junta Ficticia'), false);
  });
});

test('con --tablero las filas del TABLERO ficticio entran como proyectos; sin legible, el monitor sigue con los seis de desarrollo', async () => {
  await conTemporal(async (d) => {
    const archivo = path.join(d, 'TABLERO-ficticio.md');
    fs.writeFileSync(archivo, '| Área | Iniciativa | Estado | Próximo hito | Fecha | Bloqueo | Ficha |\n| --- | --- | --- | --- | --- | --- | --- |\n| IDC | Negocio inventado A | Negocio cerrado | — | 5-ene | — | x |\n');
    const x = await correr(d, { ajustar: (b) => ({ ...b, leerTablero: () => leerTablero({ archivo }) }) });
    assert.deepEqual(validarMonitor(fs.readFileSync(x.monitor, 'utf8')).monitor.proyectos.map((p) => p.id), ['002', '006', '007', '008', '009', '010', 'i1']);
  });
  await conTemporal(async (d) => {
    const x = await correr(d, { ajustar: (b) => ({ ...b, leerTablero: () => leerTablero({ archivo: path.join(d, 'no-esta.md') }) }) });
    assert.equal(validarMonitor(fs.readFileSync(x.monitor, 'utf8')).monitor.proyectos.length, 6);
  });
});

test('foto.json sale con EXACTAMENTE los mismos bytes con y sin monitor, y el estado se guarda igual', async () => {
  const con = await conTemporal((d) => correr(d).then((x) => ({ foto: fs.readFileSync(x.foto), estado: fs.readFileSync(path.join(x.esc.rutas.estado, 'estado.json')), r: x.r })));
  const sin = await conTemporal((d) => correr(d, { quitarMonitor: true }).then((x) => ({
    foto: fs.readFileSync(x.foto), estado: fs.readFileSync(path.join(x.esc.rutas.estado, 'estado.json')), r: x.r, hayMonitor: fs.existsSync(x.monitor),
  })));
  assert.ok(con.foto.equals(sin.foto));
  assert.ok(con.estado.equals(sin.estado));
  assert.deepEqual([con.r.ok, sin.r.ok, sin.hayMonitor], [true, true, false]);
});

const FALLAS = [
  ['la entrega falla', (b) => ({ ...b, entregarMonitor: async () => ({ ok: false, codigo: 'ENTREGA' }) }), 'aviso: monitor no entregado · paso 4 · ENTREGA'],
  ['la entrega lanza', (b) => ({ ...b, entregarMonitor: async () => { throw new Error('secreto-1'); } }), 'aviso: monitor no entregado · paso 4 · CAIDA'],
  ['el validador rechaza', (b) => ({ ...b, validarMonitor: () => ({ ok: false, codigo: 'CAMPO' }) }), 'aviso: monitor no entregado · paso 2 · ESQUEMA'],
  ['el validador lanza', (b) => ({ ...b, validarMonitor: () => { throw new Error('secreto-1'); } }), 'aviso: monitor no entregado · paso 2 · ESQUEMA'],
  ['derivar lanza', (b) => ({ ...b, derivarMonitor: () => { throw new Error('secreto-1'); } }), 'aviso: monitor no entregado · paso 1 · CAIDA'],
];

for (const [nombre, ajustar, aviso] of FALLAS) {
  test(`un monitor que falla (${nombre}) deja el aviso fijo y no cambia la salida ni la foto`, async () => {
    const sano = await conTemporal((d) => correr(d).then((x) => ({ foto: fs.readFileSync(x.foto), r: x.r })));
    await conTemporal(async (d) => {
      const x = await correr(d, { ajustar });
      assert.deepEqual({ ...x.r }, { ...sano.r }, 'misma salida');
      assert.ok(fs.readFileSync(x.foto).equals(sano.foto), 'misma foto');
      assert.deepEqual(x.avisos, [aviso]);
      assert.ok(!x.avisos.join('').includes('secreto'));
      assert.equal(fs.existsSync(path.join(x.esc.rutas.estado, 'estado.json')), true, 'el estado de la foto se guardo');
    });
  });
}

test('el TABLERO que no se puede leer, o el historial que falla, no cortan ni cambian el monitor', async () => {
  await conTemporal(async (d) => {
    const x = await correr(d, { ajustar: (b) => ({ ...b, leerTablero: async () => { throw new Error('x'); }, guardarHistorial: async () => { throw new Error('y'); } }) });
    assert.equal(x.r.ok, true);
    assert.deepEqual(x.avisos, []);
    assert.equal(validarMonitor(fs.readFileSync(x.monitor, 'utf8')).ok, true);
  });
});

test('el historial queda en <estado>/historial (700) con el evento del dia y sin sha ni rutas', async () => {
  await conTemporal(async (d) => {
    const x = await correr(d);
    const carpeta = path.join(x.esc.rutas.estado, 'historial');
    assert.equal(fs.statSync(carpeta).mode & 0o777, 0o700);
    const [archivo] = fs.readdirSync(carpeta);
    assert.match(archivo, /^[0-9]{4}-[0-9]{2}-[0-9]{2}\.json$/);
    const dia = JSON.parse(fs.readFileSync(path.join(carpeta, archivo), 'utf8'));
    assert.equal(dia.version, 1);
    assert.ok(dia.eventos.some((e) => e.tipo === 'COMMIT'));
    assert.ok(!JSON.stringify(dia).match(/[0-9a-f]{40}/));
  });
});

test('compuertaMonitor: derivar, validar, entregar y guardar el historial, en ese orden y con sus pasos', async () => {
  const orden = [];
  const leidos = { bandeja: [], historial: [], commits: { commits: [] }, despliegues: [], sesiones: { registros: [], mensajes: [], actividad: {} } };
  const deps = {
    validarMonitor: (t) => { orden.push('validar'); return validarMonitor(t); },
    entregarMonitor: async (b) => { orden.push('entregar'); assert.ok(Buffer.isBuffer(b) && b.at(-1) === 0x0a); return { ok: true, valor: true }; },
    guardarHistorial: async ({ eventos }) => { orden.push('historial'); assert.ok(Array.isArray(eventos)); return { ok: true, escrito: false }; },
    leerTablero: async () => ({ ok: true, valor: [] }),
  };
  const r = await compuertaMonitor({ leidos, ahoraMs: AHORA, deps });
  assert.equal(r.ok, true);
  assert.deepEqual(orden, ['validar', 'entregar', 'historial']);
  assert.deepEqual(Object.keys(JSON.parse(r.valor.bytes.toString('utf8'))), ['esquema', 'generado', 'contadores', 'ceo_idc', 'proyectos', 'eventos', 'programadas', 'pulso', 'tokens']);
});

test('compuertaMonitor: sin entregar no hay historial; un rechazo no entrega', async () => {
  const leidos = { bandeja: [], historial: [], commits: { commits: [] }, despliegues: [], sesiones: { registros: [], mensajes: [], actividad: {} } };
  const llamado = [];
  const base = { validarMonitor, entregarMonitor: async () => { llamado.push('e'); return { ok: false }; }, guardarHistorial: async () => { llamado.push('h'); return { ok: true }; } };
  assert.deepEqual({ ...(await compuertaMonitor({ leidos, ahoraMs: AHORA, deps: base })) }, { ok: false, paso: 4, codigo: 'ENTREGA' });
  assert.deepEqual(llamado, ['e']);
  llamado.length = 0;
  const rechaza = await compuertaMonitor({ leidos, ahoraMs: AHORA, deps: { ...base, validarMonitor: () => ({ ok: false, codigo: 'RANGO' }) } });
  assert.deepEqual({ ...rechaza }, { ok: false, paso: 2, codigo: 'ESQUEMA' });
  assert.deepEqual(llamado, []);
});

test('residente: monitor.json se escribe solo si cambia la huella (sin `generada`) o toca el latido', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d, { ahoraMs: T0 });
    const tiempo = crearRelojFalso(T0);
    const proceso = Object.assign(new EventEmitter(), { argv: ['node', 'residente.mjs', ...ARGV(esc.config)], exit() {}, stderr: { write() {} } });
    const escrituras = [];
    const monitorEn = (generada, x) => Buffer.from(`${JSON.stringify({ esquema: 'monitor-6', generada, x })}\n`);
    const falsoObservar = () => ({ close() {}, on() { return this; } });
    let corrida = 0;
    const vivo = await ejecutarPrograma(proceso, {
      cargarValidador: async () => ({ validarFoto }), observar: falsoObservar, reloj: tiempo.reloj, programar: tiempo.programar, pid: process.pid,
      recolectar: async ({ deps, ahoraMs }) => {
        corrida += 1;
        for (const x of corrida === 1 ? [1, 1, 2] : [2]) escrituras.push(await deps.entregarMonitor(monitorEn(`g${ahoraMs}-${x}`, x)));
        return OK;
      },
    });
    await tiempo.avanzar(0);
    assert.equal(await hasta(() => escrituras.length === 3), true);
    assert.deepEqual(escrituras.map((e) => e.valor), [true, false, true], 'igual y sin latido: no escribe; distinto: si');
    assert.equal(JSON.parse(fs.readFileSync(path.join(esc.rutas.entrega, 'monitor.json'), 'utf8')).x, 2);
    escrituras.length = 0;
    await tiempo.avanzar(LATIDO_FOTO_MS);
    assert.equal(await hasta(() => escrituras.length === 1), true);
    assert.equal(escrituras[0].valor, true, 'con el latido vencido escribe aunque el contenido no cambie');
    await vivo.cerrar();
  });
});

test('tokens: la corrida los pone en monitor.json (calculando, cifras o sin dato si el lector lanza) y nada de tokens va a --estado', async () => {
  await conTemporal(async (d) => {
    const esc = await escenario(d);
    const linea = (id, ms) => JSON.stringify({
      type: 'assistant', sessionId: 'sesion-secreta-7', requestId: `req_${id}`, timestamp: new Date(ms).toISOString(), cwd: '/ruta/secreta/inventada',
      message: { id: `msg_${id}`, model: 'modelo-secreto', usage: { output_tokens: 7, input_tokens: 3, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } },
    });
    fs.mkdirSync(path.join(esc.rutas.proyectos, 'carpeta-secreta', 'sesion-secreta-7', 'subagents'), { recursive: true });
    fs.writeFileSync(path.join(esc.rutas.proyectos, 'carpeta-secreta', 'extra.jsonl'), `${linea('idsecreto1', AHORA - MINUTO_MS)}\n`);
    fs.writeFileSync(path.join(esc.rutas.proyectos, 'carpeta-secreta', 'sesion-secreta-7', 'subagents', 'agent-x.jsonl'), `${linea('idsecreto2', AHORA - 2 * MINUTO_MS)}\n`);
    // la fecha de modificacion es la de la corrida simulada (el lector solo mira lo modificado en el mes)
    for (const f of ['extra.jsonl', path.join('sesion-secreta-7', 'subagents', 'agent-x.jsonl')]) fs.utimesSync(path.join(esc.rutas.proyectos, 'carpeta-secreta', f), AHORA / 1000, AHORA / 1000);
    const config = esc.config;
    const contador = crearContadorTokens({ rss: SIN_RSS, proyectos: config.proyectos, reloj: () => AHORA });
    const base = { ...dependenciasReales({ config, validarFoto, git, registrar: () => {}, leerTokens: (ms) => contador.leer(ms) }), leerDespliegues: SIN_DESPLIEGUES(), leerDespliegueActivo: ACTIVO() };
    const ruta = path.join(esc.rutas.entrega, 'monitor.json');
    // la primera lectura: la pasada de fondo aun no termina
    assert.equal((await recolectar({ config, ahoraMs: AHORA, deps: base })).ok, true);
    assert.deepEqual(JSON.parse(fs.readFileSync(ruta, 'utf8')).tokens, TOKENS_CALCULANDO);
    await contador.esperarPrimeraPasada();
    assert.equal((await recolectar({ config, ahoraMs: AHORA, deps: base })).ok, true);
    const m = validarMonitor(fs.readFileSync(ruta, 'utf8'));
    assert.equal(m.ok, true, m.codigo);
    assert.equal(m.monitor.tokens.hoy.total, 20);
    assert.equal(m.monitor.tokens.ahora_por_minuto, 4);
    contador.detener();
    // un lector que lanza deja `tokens` en null y no corta el monitor
    const roto = { ...base, leerTokens: async () => { throw new Error('x'); } };
    assert.equal((await recolectar({ config, ahoraMs: AHORA, deps: roto })).ok, true);
    assert.equal(JSON.parse(fs.readFileSync(ruta, 'utf8')).tokens, null);
    // monitor.json y la foto no llevan nada de lo leido; --estado (donde el lector de sesiones ya guarda lo suyo) no lleva ids de respuesta ni cifras de uso
    const entrega = textoDe(esc.rutas.entrega);
    for (const ajeno of ['idsecreto', 'sesion-secreta', 'carpeta-secreta', 'modelo-secreto', '/ruta/secreta', 'agent-x', 'cache_read', 'output_tokens']) assert.equal(entrega.includes(ajeno), false, `en la entrega: ${ajeno}`);
    const estado = textoDe(esc.rutas.estado);
    for (const ajeno of ['idsecreto', 'modelo-secreto', 'agent-x', 'cache_read', 'output_tokens', 'input_tokens', 'req_', 'msg_']) assert.equal(estado.includes(ajeno), false, `en --estado: ${ajeno}`);
    assert.equal(textoDe(esc.rutas.estado).includes('ahora_por_minuto'), false, 'tokens no se persiste en --estado');
    assert.equal(fs.existsSync(path.join(esc.rutas.estado, 'tokens.json')), false);
  });
});
