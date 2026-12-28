// F3 · el nombre del dueno no sale en lo servido: la limpieza cableada en las dos compuertas (foto y monitor), el aviso
// de «sin nombre» (log una vez por proceso + ATENCION) y las dependencias reales. Solo datos inventados: el nombre es
// «Zeltrion». El oraculo de «0 apariciones» es de esta prueba (no usa el modulo que se prueba).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { compuerta, derivarFoto } from '../../recolector/compuerta.mjs';
import { compuertaMonitor } from '../../recolector/compuerta-monitor.mjs';
import { derivarMonitor } from '../../recolector/monitor.mjs';
import { dependenciasReales, recolectar } from '../../recolector/recolectar.mjs';
import { crearGit } from '../../recolector/git.mjs';
import { serializar } from '../../recolector/foto.mjs';
import { ESTADO_INICIAL } from '../../recolector/estado.mjs';
import { crearLimpiaNombre, AVISO_SIN_NOMBRE } from '../../recolector/nombre-dueno.mjs';
import { crearMarcaDecide } from '../../recolector/marca-decide.mjs';
import { OPCIONES, SALIDAS, salidaCaida } from '../../recolector/config.mjs';
import { ejecutarPrograma } from '../../recolector/residente.mjs';
import { MINUTO_MS, SEGUNDO_MS, LATIDO_FOTO_MS } from '../../recolector/constantes.mjs';
import { TOPES } from '../../sitio/esquema/esquema.mjs';
import { MONITOR_TOPE_TEXTO, MONITOR_TOPE_HERRAMIENTA } from '../../sitio/esquema/monitor-esquema.mjs';
import { validarFoto } from '../../sitio/esquema/validar.mjs';
import { validarMonitor } from '../../sitio/esquema/validar-monitor.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { entorno } from './apoyo/repo-git.mjs';
import { montarEscenario, AHORA } from './apoyo/escenario.mjs';
import { crearRelojFalso } from './apoyo/reloj-falso.mjs';
import { OK } from './apoyo/montaje-bucle.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const PRINCIPAL = path.resolve(AQUI, '../../recolector/principal.mjs');
const RESIDENTE = path.resolve(AQUI, '../../recolector/residente.mjs');
const LITERAL = 'Zeltrion';
const OPCION = '--nombre-dueno';
const LIMPIA = crearLimpiaNombre(LITERAL);
/** Variantes del nombre: mayusculas, tilde, ancho completo, cero-ancho, dentro de una palabra y diminutivo. */
const VARIANTES = [LITERAL, 'ZELTRION', 'zeltri\u00f3n', '\uff3a\uff45\uff4c\uff54\uff52\uff49\uff4f\uff4e', 'Zel\u200btrion', 'ReZeltrionado', 'Zeltrioncito'];
const MARCA_FICTICIA = '\u00b7 DECIDE Junta Ficticia';
const MARCA_CON_NOMBRE = `\u00b7 DECIDE ${LITERAL}`;

// ---- oraculo propio -------------------------------------------------------------------------------------------------
const plegar = (t) => t.normalize('NFKC').toLowerCase().normalize('NFD').replace(/[\p{M}\p{Cf}]/gu, '');
const aparece = (t) => plegar(t).includes(plegar(LITERAL));

/** Cada texto del valor con su ruta (la forma del JSON, no solo los valores). */
function rutas(valor, ruta = '', salida = new Map()) {
  if (typeof valor === 'string') salida.set(ruta, valor);
  else if (valor !== null && typeof valor === 'object') for (const [k, v] of Object.entries(valor)) rutas(v, `${ruta}/${k}`, salida);
  return salida;
}
const conNombre = (valor) => [...rutas(valor)].filter(([, t]) => aparece(t)).map(([r]) => r);
const quitarTextos = (valor) => JSON.stringify(valor, (k, v) => (typeof v === 'string' ? '' : v));
const rellenar = (n) => 'palabra '.repeat(Math.ceil(n / 8)).slice(0, n).trimEnd().padEnd(n, 'x');
/** Un texto de EXACTAMENTE `tope` unidades que termina con el nombre. */
const alTope = (tope) => `${rellenar(tope - LITERAL.length - 1)} ${LITERAL}`;

// ---- la foto -------------------------------------------------------------------------------------------------------
const ms = (min) => AHORA - min * MINUTO_MS;
const PUNTAS = { codigo: null, gestion: null, odin: null };

/** Lo leido por las fuentes con el texto `con(base)` en CADA clave de texto libre de la foto. */
function leidosFoto(con = (t) => t, { vigia = { pi: 0, bi: 0, piweb: 0, inversiones: 0 }, tope = null } = {}) {
  const de = (clave, base) => (tope === null ? con(base) : tope[clave]);
  return {
    estado: ESTADO_INICIAL,
    vigia,
    commits: {
      commits: [
        { repo: 'codigo', carpeta: '009-2026-CEREBRO-IDC', ms: ms(10), autoSync: false, nuevo: true, asunto: de('texto', 'feat') },
        { repo: 'codigo', carpeta: '009-2026-CEREBRO-IDC', ms: ms(11), autoSync: false, nuevo: true, asunto: de('texto', 'fix') },
      ],
      puntas: PUNTAS,
    },
    bandeja: [{ de: 'lider', para: 'fabrica_cerebro', fecha: de('fecha', '15-01'), titulo: de('titulo', 'Titulo'), cuerpo: de('cuerpo', 'Cuerpo'), clave: 'k1' }],
    historial: [{ tipo: 'MENSAJE', ms: ms(20), de: 'lider', para: 'fabrica_cerebro', texto: de('texto', 'Mensaje'), detalle: de('detalle', 'Detalle') }],
    sesiones: {
      actividad: {},
      acciones: { lider: { ms: ms(1), texto: de('titulo', 'Edit') } },
      deducidos: {},
      integraciones: { github: { ms: ms(2), texto: de('titulo', 'gh pr') } },
      tareas: { parte_diario: { ms: ms(30), accion: { ms: ms(31), texto: de('titulo', 'Parte') } } },
      mensajes: [{ ms: ms(3), de: 'lider', para: null, para_nombre: de('nombre', 'Destino') }],
      llamadas: [{
        ms: ms(4), de: 'desarrollo_cerebro', para: 'vps', herramienta: de('nombre', 'ssh'), objetivo: de('titulo', 'host'), detalle: de('detalle', 'ssh host'),
      }],
      estado: {},
    },
    odin: { syncs: [], masViejoSinSubirMs: null, sincronizado: true, pendientes: '0', ultimaSyncMs: ms(5) },
    despliegues: [],
  };
}

const OK_ENTREGA = Object.freeze({ ok: true, valor: true });
function depsFoto(extra = {}) {
  const visto = { entregado: [], guardado: [] };
  const deps = {
    validarFoto,
    entregar: async (b) => { visto.entregado.push(b); return OK_ENTREGA; },
    guardarEstado: async (e) => { visto.guardado.push(e); return OK_ENTREGA; },
    ...extra,
  };
  return { deps, visto };
}
async function correrFoto(leidos, extra) {
  const { deps, visto } = depsFoto(extra);
  const r = await compuerta({ leidos, ahoraMs: AHORA, deps });
  return { r, visto, foto: r.ok ? JSON.parse(r.valor.bytes.toString('utf8')) : null };
}
const estadoDe = async (extra, leidos = leidosFoto()) => (await correrFoto(leidos, extra)).foto.cabecera.estado_general;
const CAIDO = { pi: 2, bi: 2, piweb: 2, inversiones: 2 };
const DEGRADADO = { pi: 2, bi: 0, piweb: 0, inversiones: 0 };

test('compuerta con limpiaNombre y el validador real: ninguna variante del nombre sale, en ninguna clave de texto', async () => {
  const claves = new Set();
  for (const variante of VARIANTES) {
    const con = (base) => `${base} ${variante} fin`;
    const sucia = await correrFoto(leidosFoto(con));
    const limpia = await correrFoto(leidosFoto(con), { limpiaNombre: LIMPIA });
    assert.equal(sucia.r.ok, true, variante);
    assert.equal(limpia.r.ok, true, variante);
    const antes = conNombre(sucia.foto);
    for (const r of antes) claves.add(r.replace(/\/\d+/g, '/#'));
    assert.deepEqual(conNombre(limpia.foto), [], `${variante}: quedo el nombre`);
    assert.equal(aparece(limpia.r.valor.bytes.toString('utf8')), false, `${variante}: quedo en los bytes`);
    assert.equal(quitarTextos(limpia.foto), quitarTextos(sucia.foto), 'misma forma');
    const esperado = variante === 'ZELTRION' ? 'DIRECCI\u00d3N' : 'Direcci\u00f3n';
    for (const ruta of antes) assert.ok(rutas(limpia.foto).get(ruta).includes(esperado), `${variante} en ${ruta}`);
  }
  // la foto se sirve sin login y ya no tiene ningun texto libre (fecha solo con su formato; lo demas, null o de lista cerrada): el nombre
  // sembrado en todas las fuentes no llega a ninguna clave, ni siquiera sin limpiar. La limpieza de las compuertas sigue cableada (ver el monitor).
  assert.deepEqual([...claves], []);
});

test('compuerta: un texto de largo igual al tope con el nombre al final se sigue entregando, ya limpio y sin pasar el tope', async () => {
  const tope = { texto: alTope(TOPES.titulo), titulo: alTope(TOPES.titulo), detalle: alTope(TOPES.texto), cuerpo: alTope(TOPES.texto), fecha: alTope(TOPES.fecha), nombre: alTope(TOPES.nombre) };
  for (const t of Object.values(tope)) assert.ok(t.endsWith(LITERAL));
  const leidos = leidosFoto(undefined, { tope });
  const sin = await correrFoto(leidos);
  assert.equal(sin.r.ok, true, 'el texto del tope exacto es valido sin limpiar');
  assert.deepEqual(conNombre(sin.foto), [], 'la foto ya no trae texto libre: el nombre no llega ni sin limpiar');
  const { r, visto, foto } = await correrFoto(leidos, { limpiaNombre: LIMPIA });
  assert.equal(r.ok, true, 'el reemplazo, mas largo, no hace que el validador lo rechace');
  assert.equal(visto.entregado.length, 1);
  assert.deepEqual(conNombre(foto), []);
  const topeDe = { fecha: TOPES.fecha, titulo: TOPES.titulo, texto: TOPES.titulo, objetivo: TOPES.titulo, ultima_texto: TOPES.titulo, cuerpo: TOPES.texto, detalle: TOPES.texto, herramienta: TOPES.nombre, para_nombre: TOPES.nombre };
  for (const [ruta, t] of rutas(foto)) {
    const clave = ruta.split('/').at(-1);
    if (Object.hasOwn(topeDe, clave)) assert.ok(t.length <= topeDe[clave], `${ruta}: ${t.length}`);
  }
});

test('compuerta sin limpiaNombre (ausente, null o undefined): los bytes son los de siempre', async () => {
  const leidos = leidosFoto((b) => `${b} ${LITERAL} fin`);
  const esperados = serializar(derivarFoto(leidos, AHORA).foto).valor;
  for (const extra of [{}, { limpiaNombre: null }, { limpiaNombre: undefined }, { limpiaNombre: null, avisoSinNombre: false }]) {
    const { r } = await correrFoto(leidos, extra);
    assert.equal(r.ok, true);
    assert.ok(r.valor.bytes.equals(esperados), JSON.stringify(extra));
    assert.equal(conNombre(JSON.parse(esperados.toString('utf8'))).length, 0, 'la foto no lleva texto libre: tampoco sin la opcion');
  }
});

test('compuerta: si limpiar lanza (RangeError o TypeError) es CAIDA sin entrega ni estado (falla cerrada)', async () => {
  for (const Error_ of [RangeError, TypeError]) {
    const limpiaNombre = Object.freeze({ limpiar: () => { throw new Error_('x'); } });
    const { r, visto } = await correrFoto(leidosFoto((b) => `${b} ${LITERAL}`), { limpiaNombre });
    assert.deepEqual({ ...r }, { ok: false, paso: 1, codigo: 'CAIDA', salida: salidaCaida(1) });
    assert.deepEqual([visto.entregado.length, visto.guardado.length], [0, 0]);
  }
});

// ---- ATENCION por la falta de la opcion -------------------------------------------------------------------------------
test('ATENCION: sin la opcion (avisoSinNombre) un NOMBRE NOMINAL pasa a ATENCION y lo demas queda igual', async () => {
  const leidos = leidosFoto();
  const sin = await correrFoto(leidos, {});
  const aviso = await correrFoto(leidos, { avisoSinNombre: true });
  assert.equal(sin.foto.cabecera.estado_general, 'NOMINAL');
  assert.equal(aviso.foto.cabecera.estado_general, 'ATENCION');
  assert.deepEqual({ ...aviso.foto, cabecera: { ...aviso.foto.cabecera, estado_general: 'NOMINAL' } }, sin.foto);
  assert.equal(aviso.r.valor.foto.cabecera.estado_general, 'ATENCION', 'la foto devuelta es la entregada');
  assert.equal(JSON.parse(aviso.visto.entregado[0].toString('utf8')).cabecera.estado_general, 'ATENCION');
});

test('ATENCION: ATENCION natural queda ATENCION y FALLA no se pisa (con y sin la opcion)', async () => {
  for (const [vigia, esperado] of [[DEGRADADO, 'ATENCION'], [CAIDO, 'FALLA']]) {
    const leidos = leidosFoto(undefined, { vigia });
    assert.equal(await estadoDe({}, leidos), esperado);
    assert.equal(await estadoDe({ avisoSinNombre: true }, leidos), esperado, 'sin la opcion no cambia lo que ya no es NOMINAL');
    assert.equal(await estadoDe({ avisoSinNombre: false, limpiaNombre: LIMPIA }, leidos), esperado, 'con la opcion es el estado de siempre');
  }
});

test('ATENCION: con la opcion valida (o deps armadas a mano sin la clave) el estado es el que habria tenido sin este cambio', async () => {
  const leidos = leidosFoto();
  assert.equal(await estadoDe({ limpiaNombre: LIMPIA, avisoSinNombre: false }, leidos), 'NOMINAL');
  assert.equal(await estadoDe({ limpiaNombre: LIMPIA }, leidos), 'NOMINAL');
  assert.equal(await estadoDe({}, leidos), 'NOMINAL');
  for (const raro of [1, 'true', {}, undefined, null]) assert.equal(await estadoDe({ avisoSinNombre: raro }, leidos), 'NOMINAL', String(raro));
});

test('ATENCION: la limpieza y el estado no mutan lo leido (la foto derivada va congelada)', async () => {
  const leidos = leidosFoto((b) => `${b} ${LITERAL}`);
  const antes = JSON.stringify(leidos);
  const { r } = await correrFoto(leidos, { limpiaNombre: LIMPIA, avisoSinNombre: true });
  assert.equal(r.ok, true);
  assert.equal(JSON.stringify(leidos), antes);
  assert.equal(r.valor.foto.cabecera.estado_general, 'ATENCION');
});

// ---- el monitor --------------------------------------------------------------------------------------------------------
const registro = (ahora) => ({ rol: 'desarrollo_cerebro', proyecto: '009', ms: ms(1), etapas: {}, ahora: { ms: ms(1), ...ahora } });

function leidosMonitor(con = (t) => t, marca = MARCA_FICTICIA, tope = null) {
  const de = (clave, base) => (tope === null ? con(base) : tope[clave]);
  const item = (titulo) => ({ de: 'lider', para: 'fabrica_cerebro', fecha: '15-01 09:00', titulo, cuerpo: 'cuerpo', clave: titulo });
  return {
    bandeja: [item(`Tema ${con('uno')} ${marca}`), item(`Otro ${con('dos')} ${marca}`), item(`Sin marca ${con('tres')}`)],
    historial: [
      { tipo: 'MENSAJE', ms: ms(20), de: 'lider', para: 'fabrica_cerebro', texto: `Mensaje ${con('a')} ${marca}`, detalle: null },
      { tipo: 'MENSAJE', ms: ms(21), de: 'lider', para: 'fabrica_cerebro', texto: de('titulo', 'Mensaje b'), detalle: null },
      { tipo: 'CIERRE', ms: ms(22), de: 'fabrica_cerebro', para: 'lider', texto: `Cierre ${con('c')}`, detalle: null },
    ],
    commits: { commits: [{ repo: 'codigo', carpeta: '009-2026-CEREBRO-IDC', ms: ms(10), autoSync: false, asunto: `cambio ${con('d')}` }] },
    despliegues: [],
    sesiones: { registros: [registro({ herramienta: de('herramienta', 'Edit'), objetivo: de('titulo', 'plan') })], mensajes: [], actividad: {} },
  };
}
const tableroDe = (con, tope = null) => [
  { codigo: '[009]', titulo: tope === null ? `Cerebro ${con('e')}` : tope.titulo, area: 'IDC', estado: 'EN_CURSO', fecha: '2027-01-10' },
  { codigo: '', titulo: `Negocio ${con('f')}`, area: 'IDC', estado: 'CERRADO', fecha: null },
];
const programadasDe = (con, tope = null) => ({
  app: [{ displayName: tope === null ? `Parte ${con('g')}` : tope.herramienta, cronExpression: tope === null ? `cada ${con('h')}` : tope.herramienta, enabled: true, lastRunAt: '2027-01-15T10:00:00Z' }],
  launchd: { filas: [], estados: null },
});

function depsMonitor(con, extra = {}, tope = null) {
  const visto = { entregado: [], historial: [] };
  const deps = {
    leerTablero: async () => ({ ok: true, valor: tableroDe(con, tope) }),
    leerProgramadas: async () => programadasDe(con, tope),
    entregarMonitor: async (b) => { visto.entregado.push(b); return OK_ENTREGA; },
    guardarHistorial: async ({ eventos }) => { visto.historial.push(eventos); },
    marcaDecide: MARCA_FICTICIA,
    ...extra,
  };
  return { deps, visto };
}
async function correrMonitor({ con = (t) => t, marca = MARCA_FICTICIA, extra = {}, tope = null, leidos = leidosMonitor(con, marca, tope) } = {}) {
  const { deps, visto } = depsMonitor(con, { marcaDecide: marca, ...extra }, tope);
  const r = await compuertaMonitor({ leidos, ahoraMs: AHORA, deps });
  return { r, visto, monitor: r.ok ? JSON.parse(r.valor.bytes.toString('utf8')) : null };
}

test('compuertaMonitor con limpiaNombre y el validador real: ninguna variante sale, en ninguna clave de texto', async () => {
  const claves = new Set();
  for (const variante of VARIANTES) {
    const con = (base) => `${base} ${variante} fin`;
    const sucia = await correrMonitor({ con });
    const limpia = await correrMonitor({ con, extra: { limpiaNombre: LIMPIA } });
    assert.equal(sucia.r.ok, true, variante);
    assert.equal(limpia.r.ok, true, variante);
    const antes = conNombre(sucia.monitor);
    for (const r of antes) claves.add(r.replace(/\/\d+/g, '/#'));
    assert.deepEqual(conNombre(limpia.monitor), [], `${variante}: quedo el nombre`);
    assert.equal(aparece(limpia.r.valor.bytes.toString('utf8')), false);
    assert.equal(quitarTextos(limpia.monitor), quitarTextos(sucia.monitor), 'misma forma');
    const esperado = variante === 'ZELTRION' ? 'DIRECCI\u00d3N' : 'Direcci\u00f3n';
    for (const ruta of antes) assert.ok(rutas(limpia.monitor).get(ruta).includes(esperado), `${variante} en ${ruta}`);
    assert.deepEqual(limpia.r.valor.monitor, limpia.monitor, 'el monitor devuelto es el entregado');
    assert.equal(limpia.visto.historial.length, 1);
    assert.deepEqual(conNombre(limpia.visto.historial), [], 'el historial que se guarda ya va limpio');
  }
  // monitor.json se sirve sin login: las claves que aun pueden traer el nombre sembrado son solo el titulo de una fila IDC y el nombre/cron de una tarea programada
  for (const r of claves) assert.ok(/\/(titulo|nombre|cron)$/.test(r), `clave inesperada: ${r}`);
});

test('compuertaMonitor: un texto de largo igual al tope con el nombre al final se sigue entregando, limpio', async () => {
  const tope = { titulo: alTope(MONITOR_TOPE_TEXTO), herramienta: alTope(MONITOR_TOPE_HERRAMIENTA) };
  const sin = await correrMonitor({ tope });
  assert.equal(sin.r.ok, true, 'el tope exacto es valido sin limpiar');
  assert.ok(conNombre(sin.monitor).length >= 1, 'sin limpiar, el nombre llega al menos por el titulo de la fila IDC');
  const { r, monitor } = await correrMonitor({ tope, extra: { limpiaNombre: LIMPIA } });
  assert.equal(r.ok, true);
  assert.deepEqual(conNombre(monitor), []);
  assert.equal(validarMonitor(r.valor.bytes.toString('utf8')).ok, true);
});

test('compuertaMonitor: la marca DECIDE, su conteo y los eventos DECISION se calculan sobre el texto CRUDO (igual con y sin limpieza)', async () => {
  for (const marca of [MARCA_FICTICIA, MARCA_CON_NOMBRE]) {
    const con = (base) => `${base} ${LITERAL}`;
    const sin = await correrMonitor({ con, marca });
    const limpia = await correrMonitor({ con, marca, extra: { limpiaNombre: LIMPIA } });
    assert.equal(limpia.r.ok, true);
    assert.equal(sin.monitor.contadores.decide_direccion, 2, marca);
    assert.equal(limpia.monitor.contadores.decide_direccion, 2, marca);
    assert.deepEqual(limpia.monitor.eventos.map((e) => [e.id, e.tipo]), sin.monitor.eventos.map((e) => [e.id, e.tipo]));
    assert.equal(limpia.monitor.eventos.filter((e) => e.tipo === 'DECISION').length, 1);
    assert.deepEqual(conNombre(limpia.monitor), []);
    assert.ok(crearMarcaDecide(marca).lleva(`x ${marca}`), 'la marca es valida');
  }
});

test('compuertaMonitor sin limpiaNombre (ausente, null o undefined): los bytes son los de siempre', async () => {
  const con = (b) => `${b} ${LITERAL} fin`;
  const leidos = leidosMonitor(con);
  const { monitor } = derivarMonitor({
    leidos, tablero: tableroDe(con), programadas: programadasDe(con), marcaDecide: crearMarcaDecide(MARCA_FICTICIA), ahoraMs: AHORA,
  });
  const esperados = Buffer.from(`${JSON.stringify(monitor)}\n`, 'utf8');
  for (const extra of [{}, { limpiaNombre: null }, { limpiaNombre: undefined }, { limpiaNombre: null, avisoSinNombre: true }]) {
    const { r } = await correrMonitor({ con, leidos, extra });
    assert.equal(r.ok, true);
    assert.ok(r.valor.bytes.equals(esperados), JSON.stringify(extra));
  }
});

test('compuertaMonitor: si limpiar lanza es CAIDA sin entrega ni historial (falla cerrada)', async () => {
  for (const Error_ of [RangeError, TypeError]) {
    const limpiaNombre = Object.freeze({ limpiar: () => { throw new Error_('x'); } });
    const { r, visto } = await correrMonitor({ con: (b) => `${b} ${LITERAL}`, extra: { limpiaNombre } });
    assert.deepEqual({ ...r }, { ok: false, paso: 1, codigo: 'CAIDA' });
    assert.deepEqual([visto.entregado.length, visto.historial.length], [0, 0]);
  }
});

// ---- las dependencias reales ---------------------------------------------------------------------------------------------
const CONFIG_BASE = {
  odin: '/inventado/odin', bandeja: '/inventado/odin/BANDEJA.md', sesionesLog: '/inventado/s.log', proyectos: '/inventado/p', vigia: '/inventado/v',
  repoCodigo: '/inventado/c', repoGestion: '/inventado/g', estado: '/inventado/estado', entrega: '/inventado/entrega', ejecutables: '/inventado/e', plistWeb: '/inventado/w.plist',
};
const realesDe = (extra = {}, registrar = () => {}) => dependenciasReales({ config: { ...CONFIG_BASE, ...extra }, validarFoto, git: () => {}, registrar });

/** Todos los textos que cuelgan de un valor (objetos, arreglos, Map, Set y el codigo de cada funcion). */
function textosDe(valor, visto = new Set(), salida = []) {
  if (typeof valor === 'string') salida.push(valor);
  else if (typeof valor === 'function') salida.push(String(valor));
  if (valor === null || typeof valor !== 'object' || visto.has(valor)) return salida;
  visto.add(valor);
  const hijos = valor instanceof Map ? [...valor.keys(), ...valor.values()] : valor instanceof Set ? [...valor] : Reflect.ownKeys(valor).flatMap((k) => [k, valor[k]]);
  for (const h of hijos) textosDe(h, visto, salida);
  return salida;
}

test('dependenciasReales: sin la clave o sin la opcion no hay limpia; el aviso solo existe con nombreDueno null', () => {
  const sinClave = realesDe();
  assert.equal(sinClave.limpiaNombre, null);
  assert.equal(sinClave.avisoSinNombre, true, 'una configuracion armada a mano sin la clave tambien avisa (B4): sin limpieza no hay silencio');
  const sinOpcion = realesDe({ nombreDueno: null });
  assert.equal(sinOpcion.limpiaNombre, null);
  assert.equal(sinOpcion.avisoSinNombre, true);
});

test('dependenciasReales: un literal invalido o que no es texto a mano (sin limpia) tambien da aviso y no cierra sin avisar (B4)', () => {
  for (const malo of ['Zel', 'Zel trion', 'Direccion', '', 5, {}, undefined]) {
    const deps = realesDe({ nombreDueno: malo });
    assert.equal(deps.limpiaNombre, null, JSON.stringify(malo));
    assert.equal(deps.avisoSinNombre, true, JSON.stringify(malo));
  }
});

test('dependenciasReales: con la opcion valida hay limpia, sin aviso, y el literal no queda en ningun texto de las deps', () => {
  const deps = realesDe({ nombreDueno: LITERAL });
  assert.equal(deps.avisoSinNombre, false);
  assert.equal(typeof deps.limpiaNombre.limpiar, 'function');
  assert.equal(deps.limpiaNombre.limpiar(`hola ${LITERAL}`), 'hola Direcci\u00f3n');
  assert.ok(Object.hasOwn(deps, 'marcaDecide') && !Object.hasOwn(deps, 'nombreDueno'));
  const textos = textosDe(deps);
  assert.ok(textos.length > 10);
  assert.equal(textos.filter(aparece).length, 0);
  assert.equal(textosDe(realesDe({ nombreDueno: null })).filter(aparece).length, 0);
});

test('dependenciasReales: la limpieza llega al almacen del historial (guardarHistorial escribe el titulo sin el nombre)', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d, { ahoraMs: AHORA });
    for (const [nombreDueno, esperado] of [[LITERAL, 'Tema Direcci\u00f3n'], [null, `Tema ${LITERAL}`]]) {
      const deps = dependenciasReales({ config: { ...esc.config, nombreDueno }, validarFoto, git: () => {}, registrar: () => {} });
      const evento = { ms: ms(5), proyecto: '009', tipo: 'MENSAJE', etapa: null, rol: 'lider', titulo: `Tema ${LITERAL}` };
      assert.equal((await deps.guardarHistorial({ eventos: [evento], ahoraMs: AHORA })).ok, true);
      const carpeta = path.join(esc.rutas.estado, 'historial');
      const [archivo] = fs.readdirSync(carpeta);
      const dia = JSON.parse(fs.readFileSync(path.join(carpeta, archivo), 'utf8'));
      assert.deepEqual(dia.eventos.map((e) => e.titulo), [esperado]);
      fs.rmSync(carpeta, { recursive: true });
    }
  });
});

test('dependenciasReales: las dependencias de la foto y del monitor cableadas llevan la limpieza hasta lo entregado (recolectar real)', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d, { ahoraMs: AHORA });
    fs.writeFileSync(esc.config.bandeja, `# BANDEJA\n\n- [ ] **Para L\u00edder de F\u00e1brica \u00b7 15-01 09:30** Titulo ${LITERAL} \u00b7 DECIDE Junta Ficticia\n  Cuerpo de ${LITERAL}\n`);
    const salida = [];
    for (const nombreDueno of [LITERAL, null]) {
      const config = { ...esc.config, nombreDueno };
      const base = dependenciasReales({ config, validarFoto, git: crearGit({ entorno: entorno(AHORA) }), registrar: (l) => salida.push(l) });
      const deps = { ...base, leerDespliegues: async () => ({ ok: true, valor: [] }) };
      const r = await recolectar({ config, ahoraMs: AHORA, deps });
      assert.equal(r.ok, true, String(nombreDueno));
      const textos = ['foto.json', 'monitor.json'].map((n) => fs.readFileSync(path.join(esc.rutas.entrega, n), 'utf8'));
      assert.equal(textos.some(aparece), false, 'foto.json y monitor.json no traen texto de la BANDEJA: el nombre no sale ni siquiera sin la opcion');
      // el historial privado (estado) guarda el texto: con la opcion sale limpio (la corrida sin opcion repite los mismos eventos y no los reescribe)
      if (nombreDueno === LITERAL) assert.equal(aparece(textoDeCarpeta(esc.rutas.estado)), false, 'estado limpio');
      const foto = JSON.parse(textos[0]);
      assert.equal(foto.cabecera.estado_general, nombreDueno === null ? 'ATENCION' : 'NOMINAL');
      assert.equal(salida.includes(AVISO_SIN_NOMBRE), false, 'el aviso de log no sale de dependenciasReales ni de recolectar');
    }
  });
});

// ---- los programas (subproceso) -----------------------------------------------------------------------------------------
const NOMBRE_OPCION = {
  '--odin': 'odin', '--bandeja': 'bandeja', '--sesiones-log': 'sesionesLog', '--proyectos': 'proyectos', '--vigia': 'vigia',
  '--repo-codigo': 'repoCodigo', '--repo-gestion': 'repoGestion', '--estado': 'estado', '--entrega': 'entrega',
  '--ejecutables': 'ejecutables', '--plist-web': 'plistWeb',
};
const argvDe = (config, extra = []) => [...OPCIONES.flatMap((o) => [o, config[NOMBRE_OPCION[o]]]), ...extra];
const LIMITE_MS = 60 * SEGUNDO_MS;
const BANDEJA = `# BANDEJA\n\n- [ ] **Para L\u00edder de F\u00e1brica \u00b7 15-01 09:30** Titulo de ${LITERAL}\n  Cuerpo de ${LITERAL} ZELTRION\n`;

/** El escenario con la hora REAL (el programa usa el reloj del sistema) y un item de la BANDEJA con el nombre. */
async function escenarioVivo(d) {
  const ahora = Date.now();
  const esc = await montarEscenario(d, { ahoraMs: ahora, historial: [{ texto: BANDEJA, ms: ahora - 20 * MINUTO_MS }] });
  return esc;
}
const textoDeCarpeta = (dir) => fs.readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter((e) => e.isFile()).map((e) => fs.readFileSync(path.join(e.parentPath, e.name), 'utf8')).join('\n');
const lineas = (t) => t.split('\n').filter((l) => l !== '');
// Lineas fijas que el programa real escribe segun la MAQUINA, no segun el nombre: sin `plutil` (el runner de CI es Linux) no se
// puede leer el plist de la web. No son del aviso ni de la limpieza; el resto de stderr y stdout se exige exacto.
const LINEAS_DEL_ENTORNO = new Set(['despliegues: el plist de la web no se pudo leer, ninguno queda EN PRODUCCION']);
const lineasPropias = (t) => lineas(t).filter((l) => !LINEAS_DEL_ENTORNO.has(l));

function lanzar(programa, argv, { listo = null } = {}) {
  return new Promise((resolver) => {
    const hijo = spawn(process.execPath, [programa, ...argv], { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    hijo.stdout.on('data', (t) => { stdout += t; });
    hijo.stderr.on('data', (t) => { stderr += t; });
    const reloj = setTimeout(() => hijo.kill('SIGKILL'), LIMITE_MS);
    const sondeo = listo === null ? null : setInterval(() => { if (listo()) hijo.kill('SIGTERM'); }, 50);
    hijo.on('close', (codigo) => { clearTimeout(reloj); clearInterval(sondeo); resolver({ codigo, stdout, stderr }); });
  });
}

test('principal como programa: sin la opcion el aviso sale UNA vez por stderr y la foto queda en ATENCION', async () => {
  await conTemporal(async (d) => {
    const esc = await escenarioVivo(d);
    const x = await lanzar(PRINCIPAL, argvDe(esc.config));
    assert.equal(x.codigo, 0, x.stderr);
    assert.equal(x.stdout, '');
    assert.deepEqual(lineas(x.stderr).filter((l) => l === AVISO_SIN_NOMBRE).length, 1);
    assert.deepEqual(lineasPropias(x.stderr), [AVISO_SIN_NOMBRE], 'ninguna otra linea, salvo las que dependen de la maquina');
    assert.equal(JSON.parse(fs.readFileSync(path.join(esc.rutas.entrega, 'foto.json'), 'utf8')).cabecera.estado_general, 'ATENCION');
  });
});

test('principal como programa: con la opcion valida no hay aviso, la foto es NOMINAL y el nombre no esta en entrega, estado, stdout ni stderr', async () => {
  await conTemporal(async (d) => {
    const esc = await escenarioVivo(d);
    const x = await lanzar(PRINCIPAL, argvDe(esc.config, [OPCION, LITERAL]));
    assert.equal(x.codigo, 0, x.stderr);
    assert.deepEqual(lineasPropias(x.stdout + x.stderr), [], 'ni el aviso ni otra linea, salvo las que dependen de la maquina');
    assert.equal(aparece(x.stdout + x.stderr), false);
    const foto = JSON.parse(fs.readFileSync(path.join(esc.rutas.entrega, 'foto.json'), 'utf8'));
    assert.equal(foto.cabecera.estado_general, 'NOMINAL');
    assert.ok(foto.bandeja.every((i) => i.titulo === null && i.cuerpo === null), 'la bandeja sale sin texto');
    assert.ok(textoDeCarpeta(esc.rutas.estado).includes('Direcci\u00f3n'), 'el historial privado guarda el texto, ya con el nombre limpio');
    const entrega = textoDeCarpeta(esc.rutas.entrega);
    assert.equal(aparece(entrega), false, 'entrega');
    assert.equal(aparece(textoDeCarpeta(esc.rutas.estado)), false, 'estado');
  });
});

test('principal como programa: una opcion invalida sale con 20, sin entrega y sin imprimir el valor', async () => {
  await conTemporal(async (d) => {
    const esc = await escenarioVivo(d);
    for (const valor of ['Zel trion', `${LITERAL}1`, 'ab', '']) {
      const x = await lanzar(PRINCIPAL, argvDe(esc.config, [OPCION, valor]));
      assert.equal(x.codigo, SALIDAS.CONFIG, valor);
      assert.equal(x.stdout + x.stderr, '', 'ni el valor ni el aviso');
    }
    assert.deepEqual(fs.readdirSync(esc.rutas.entrega), []);
    const repetida = await lanzar(PRINCIPAL, argvDe(esc.config, [OPCION, LITERAL, OPCION, LITERAL]));
    assert.equal(repetida.codigo, SALIDAS.CONFIG);
    assert.equal(repetida.stdout + repetida.stderr, '');
  });
});

test('residente como programa: sin la opcion el aviso sale UNA vez por arranque; con ella no sale', async () => {
  for (const [extra, avisos] of [[[], 1], [[OPCION, LITERAL], 0]]) {
    await conTemporal(async (d) => {
      const esc = await escenarioVivo(d);
      const foto = path.join(esc.rutas.entrega, 'foto.json');
      const x = await lanzar(RESIDENTE, argvDe(esc.config, extra), { listo: () => fs.existsSync(foto) && fs.existsSync(path.join(esc.rutas.entrega, 'monitor.json')) });
      assert.equal(x.codigo, 0, x.stderr);
      assert.equal(lineas(x.stderr).filter((l) => l === AVISO_SIN_NOMBRE).length, avisos, x.stderr);
      assert.equal(aparece(x.stdout + x.stderr), false);
      if (avisos === 0) assert.equal(aparece(textoDeCarpeta(esc.rutas.entrega)), false);
      assert.equal(JSON.parse(fs.readFileSync(foto, 'utf8')).cabecera.estado_general, avisos === 1 ? 'ATENCION' : 'NOMINAL');
    });
  }
});

test('residente: arrancar y correr varias veces NO escribe el aviso (solo el bloque del programa), y cada corrida lleva la limpieza o el aviso de ATENCION', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d, { ahoraMs: AHORA });
    for (const [extra, limpia] of [[[], false], [[OPCION, LITERAL], true]]) {
      const tiempo = crearRelojFalso(AHORA);
      const escritos = [];
      const proceso = Object.assign(new EventEmitter(), { argv: ['node', 'residente.mjs', ...argvDe(esc.config, extra)], exit() {}, stderr: { write: (t) => { escritos.push(t); } } });
      const escrituraReal = process.stderr.write;
      process.stderr.write = (t) => { escritos.push(String(t)); return true; };
      const vistas = [];
      let vivo;
      try {
        vivo = await ejecutarPrograma(proceso, {
          cargarValidador: async () => ({ validarFoto }), observar: () => ({ close() {}, on() { return this; } }), reloj: tiempo.reloj, programar: tiempo.programar, pid: process.pid,
          recolectar: async ({ deps }) => { vistas.push(deps); return OK; },
        });
        await tiempo.avanzar(0);
        await tiempo.avanzar(LATIDO_FOTO_MS);
        await tiempo.avanzar(LATIDO_FOTO_MS);
        await vivo.cerrar();
      } finally {
        process.stderr.write = escrituraReal;
      }
      assert.ok(vistas.length >= 2, 'al menos dos corridas');
      for (const deps of vistas) {
        assert.equal(deps.avisoSinNombre, !limpia);
        assert.equal(typeof deps.limpiaNombre?.limpiar === 'function', limpia);
        assert.equal(textosDe(deps).filter(aparece).length, 0);
      }
      assert.equal(escritos.join('').includes(AVISO_SIN_NOMBRE), false);
    }
  });
});
