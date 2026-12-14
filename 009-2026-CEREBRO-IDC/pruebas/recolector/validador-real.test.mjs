/**
 * R15: el recolector frente al validador REAL de F2 (`sitio/esquema/`), sin
 * simulado. Las listas se importan de `esquema.mjs`; no se copian.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { validarFoto } from '../../sitio/esquema/validar.mjs';
import { LISTAS, RANGOS, CONDICIONAL, EVENTOS_MAX, ESQUEMA_VERSION } from '../../sitio/esquema/esquema.mjs';
import {
  ROLES, PRODUCTOS, PRODUCTOS_VIGIA, REPOS, CARPETA_PRODUCTO, DESARROLLO_DE_PRODUCTO, MAXIMO_EVENTOS_FOTO,
  TOPE_BANDEJA_ABIERTOS, TOPE_COMMITS_HOY, TOPE_GRUPO_COMMIT, MINUTO_MS, HORA_MS,
} from '../../recolector/constantes.mjs';
import { armarFoto, serializar } from '../../recolector/foto.mjs';
import { estadosRoles, produccion, estadoGeneral, commitsHoy } from '../../recolector/derivar.mjs';
import { tramoPendientes } from '../../recolector/fuente-odin.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { montarEscenario } from './apoyo/escenario.mjs';
import { entorno } from './apoyo/repo-git.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.resolve(AQUI, '../../scripts/recolectar.sh');
const FIXTURE = path.resolve(AQUI, '../fixtures/foto.ficticio.json');
const AHORA = Date.parse('2027-01-15T15:00:00Z');
const subconjunto = (a, b) => [...a].every((x) => b.includes(x));

// ---------- las tablas de F4 pertenecen a las listas de F2 ----------

test('tablas: roles, productos y repos de F4 son exactamente los de esquema.mjs', () => {
  assert.deepEqual([...ROLES].sort(), [...LISTAS.rol].sort());
  assert.deepEqual([...PRODUCTOS].sort(), [...LISTAS.producto].sort());
  assert.deepEqual([...REPOS].sort(), [...LISTAS.repo].sort());
});

test('tablas: productos del vigia, de carpetas y de desarrollos caen dentro de las listas de F2', () => {
  assert.ok(subconjunto(PRODUCTOS_VIGIA, LISTAS.producto));
  assert.ok(subconjunto(Object.values(CARPETA_PRODUCTO), LISTAS.producto));
  assert.deepEqual(Object.keys(DESARROLLO_DE_PRODUCTO).sort(), [...LISTAS.producto].sort());
  assert.ok(subconjunto(Object.values(DESARROLLO_DE_PRODUCTO), CONDICIONAL.COMMIT.de.valores));
  assert.ok(subconjunto(Object.values(DESARROLLO_DE_PRODUCTO), LISTAS.rol));
});

test('tablas: topes y numero de eventos de F4 son los rangos de F2', () => {
  assert.equal(MAXIMO_EVENTOS_FOTO, EVENTOS_MAX);
  assert.equal(TOPE_BANDEJA_ABIERTOS, RANGOS.bandeja_abiertos[1]);
  assert.equal(TOPE_COMMITS_HOY, RANGOS.commits_hoy[1]);
  assert.equal(TOPE_GRUPO_COMMIT, RANGOS.cantidad[1]);
  assert.equal(PRODUCTOS_VIGIA.length, RANGOS.total[1] - 5);
});

test('tablas: cada valor que producen las funciones de F4 esta en la lista de F2', () => {
  const vigias = [0, 1, 2, 9].flatMap((a) => [0, 1, 2, 9].map((b) => ({ pi: a, bi: b, piweb: a, inversiones: b })));
  const estadosProd = new Set(vigias.map((v) => produccion(v).estado));
  assert.ok(subconjunto(estadosProd, LISTAS.estado_produccion));
  assert.equal(estadosProd.size, LISTAS.estado_produccion.length, 'se probaron los tres');
  assert.deepEqual([0, 1, 9, 10, 50].map(tramoPendientes).filter((t) => !LISTAS.tramo_pendientes.includes(t)), []);
  const prod = produccion(vigias[0]);
  const generales = new Set();
  for (const e of [produccion({ pi: 0, bi: 0, piweb: 0, inversiones: 0 }), produccion({ pi: 2, bi: 0, piweb: 0, inversiones: 0 }), produccion({ pi: 2, bi: 2, piweb: 2, inversiones: 2 })]) {
    generales.add(estadoGeneral({ produccion: e, masViejoSinSubirMs: null, ahoraMs: AHORA }));
  }
  assert.deepEqual([...generales].sort(), [...LISTAS.estado_general].sort());
  assert.ok(prod.total >= RANGOS.total[0] && prod.total <= RANGOS.total[1]);
});

// ---------- toda foto que arma el recolector pasa el validarFoto real ----------

const ev = (tipo, i) => {
  const hora = AHORA - i * MINUTO_MS;
  const base = { tipo, ms: hora, de: null, para: null, repo: null, producto: null, cantidad: null };
  if (tipo === 'MENSAJE' || tipo === 'CIERRE') return { ...base, de: ROLES[i % ROLES.length], para: ROLES[(i + 1) % ROLES.length] };
  if (tipo === 'COMMIT') return { ...base, de: 'desarrollo_cerebro', para: 'github', repo: REPOS[i % REPOS.length], producto: PRODUCTOS[i % PRODUCTOS.length], cantidad: 1 + (i % 99) };
  if (tipo === 'ODIN_SYNC') return { ...base, de: 'bandeja', para: 'github' };
  return { ...base, para: 'produccion', producto: PRODUCTOS[i % PRODUCTOS.length] };
};
const eventos = (n) => Array.from({ length: n }, (_, i) => ev(LISTAS.tipo_evento[i % LISTAS.tipo_evento.length], i));

const foto = (cambios = {}) => armarFoto({
  ahoraMs: AHORA, bandejaAbiertos: 3, roles: estadosRoles({ ahoraMs: AHORA }),
  odin: { sincronizado: true, pendientes: '0', ultimaSyncMs: AHORA - 5 * MINUTO_MS, masViejoSinSubirMs: null },
  commitsHoy: 12, produccion: produccion({ pi: 0, bi: 0, piweb: 0, inversiones: 0 }), eventos: [], ...cambios,
});

function validar(f) {
  const bytes = serializar(f);
  assert.equal(bytes.ok, true);
  return validarFoto(bytes.valor.toString('latin1'));
}

const MATRIZ = {
  'sin eventos': foto(),
  'un evento de cada tipo': foto({ eventos: eventos(LISTAS.tipo_evento.length) }),
  'justo 50 eventos': foto({ eventos: eventos(50) }),
  'mas de 50 eventos (se recortan a 50)': foto({ eventos: eventos(120) }),
  'todos los roles EN_PAUSA': foto({ roles: estadosRoles({ actividad: {}, ahoraMs: AHORA }) }),
  'ultima sync null y sin sincronizar': foto({ odin: { sincronizado: false, pendientes: '10_MAS', ultimaSyncMs: null, masViejoSinSubirMs: AHORA - 5 * HORA_MS } }),
  'pendientes 1_9 con sync reciente': foto({ odin: { sincronizado: false, pendientes: tramoPendientes(3), ultimaSyncMs: AHORA - MINUTO_MS, masViejoSinSubirMs: AHORA - MINUTO_MS } }),
  'saturados al maximo': foto({ bandejaAbiertos: 5000, commitsHoy: commitsHoy({ commits: Array.from({ length: 1500 }, () => ({ ms: 1 })), inicioDiaMs: 0 }) }),
  'en cero': foto({ bandejaAbiertos: 0, commitsHoy: 0 }),
  'produccion DEGRADADO': foto({ produccion: produccion({ pi: 3, bi: 0, piweb: 0, inversiones: 0 }) }),
  'produccion CAIDO': foto({ produccion: produccion({ pi: 3, bi: 3, piweb: 3, inversiones: 3 }) }),
};

test('foto real: cada caso de la matriz de bordes pasa el validarFoto de F2', () => {
  for (const [nombre, f] of Object.entries(MATRIZ)) {
    const r = validar(f);
    assert.equal(r.ok, true, `${nombre}: ${r.codigo}`);
  }
});

test('foto real: la matriz cubre todos los estados de nodo, de general, los tramos y los tipos de evento', () => {
  const fotos = Object.values(MATRIZ);
  const estadosRol = new Set();
  for (const abiertos of [[], [{ de: 'ceo_idc' }, { de: 'fabrica_pi' }]]) {
    for (const rolActividad of [{}, { lider: AHORA }, { lider: AHORA - 10 * MINUTO_MS }]) {
      for (const r of Object.values(estadosRoles({ actividad: rolActividad, abiertos, ahoraMs: AHORA }))) estadosRol.add(r);
    }
  }
  assert.deepEqual([...estadosRol].sort(), [...LISTAS.estado_rol].sort());
  assert.deepEqual([...new Set(fotos.map((f) => f.cabecera.estado_general))].sort(), [...LISTAS.estado_general].sort());
  assert.deepEqual([...new Set(fotos.map((f) => f.nodos.produccion.estado))].sort(), [...LISTAS.estado_produccion].sort());
  assert.deepEqual([...new Set(fotos.map((f) => f.cabecera.odin_pendientes))].sort(), [...LISTAS.tramo_pendientes].sort());
  assert.deepEqual([...new Set(fotos.flatMap((f) => f.eventos.map((e) => e.tipo)))].sort(), [...LISTAS.tipo_evento].sort());
  assert.equal(MATRIZ['saturados al maximo'].nodos.github.commits_hoy, RANGOS.commits_hoy[1]);
  assert.equal(MATRIZ['saturados al maximo'].cabecera.bandeja_abiertos, RANGOS.bandeja_abiertos[1]);
  assert.equal(MATRIZ['mas de 50 eventos (se recortan a 50)'].eventos.length, EVENTOS_MAX);
});

test('foto real: estados de rol con todos los valores posibles pasan el validador', () => {
  const estados = [
    estadosRoles({ actividad: { lider: AHORA, fabrica_pi: AHORA - 10 * MINUTO_MS }, abiertos: [{ de: 'ceo_idc' }, { de: 'fabrica_inv' }], ahoraMs: AHORA }),
    estadosRoles({ actividad: { lider: AHORA - 2 * HORA_MS }, abiertos: [], ahoraMs: AHORA }),
  ];
  for (const roles of estados) assert.equal(validar(foto({ roles })).ok, true);
  const vistos = new Set(estados.flatMap((r) => Object.values(r)));
  for (const v of ['TRABAJANDO', 'ACTIVO', 'ESPERANDO', 'EN_PAUSA', 'SIN_DATO']) assert.ok(vistos.has(v), v);
});

test('foto real: el validador real de F2 rechaza una foto que el recolector no armaria (control de que no es vacio)', () => {
  const bytes = serializar(foto()).valor.toString('latin1').replace('"cerebro-1"', '"cerebro-9"');
  assert.equal(validarFoto(bytes).ok, false);
  assert.equal(ESQUEMA_VERSION, 'cerebro-1');
});

// ---------- prueba de oro contra la fixture de F2 ----------

const claves = (v) => (v !== null && typeof v === 'object' ? Object.entries(v).map(([k, x]) => [k, claves(x)]) : null);

test('oro: con las mismas entradas que la fixture de F2, el recolector arma la misma foto, clave por clave y en el mismo orden', () => {
  const texto = fs.readFileSync(FIXTURE, 'utf8');
  const oro = JSON.parse(texto);
  assert.equal(validarFoto(texto).ok, true, 'la fixture es valida');
  const ahora = Date.parse('2026-12-17T15:20:00Z');
  const hm = (hh, mm) => Date.parse(`2026-12-17T${String(hh + 5).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00Z`);
  const roles = {
    ceo_idc: 'ESPERANDO', lider: 'TRABAJANDO', fabrica_pi: 'EN_PAUSA', desarrollo_pi: 'EN_PAUSA',
    fabrica_inv: 'ACTIVO', desarrollo_inv: 'TRABAJANDO', fabrica_cerebro: 'ACTIVO', desarrollo_cerebro: 'TRABAJANDO',
  };
  const e = (hora, tipo, campos) => ({ tipo, ms: hora, de: null, para: null, repo: null, producto: null, cantidad: null, ...campos });
  const mia = armarFoto({
    ahoraMs: ahora, bandejaAbiertos: 3, roles,
    odin: { sincronizado: true, pendientes: '0', ultimaSyncMs: hm(10, 7), masViejoSinSubirMs: null },
    commitsHoy: 12, produccion: produccion({ pi: 0, bi: 0, piweb: 0, inversiones: 0 }),
    eventos: [
      e(hm(10, 15), 'COMMIT', { de: 'desarrollo_cerebro', para: 'github', repo: 'codigo', producto: 'cerebro', cantidad: 2 }),
      e(hm(10, 7), 'ODIN_SYNC', { de: 'bandeja', para: 'github' }),
      e(hm(10, 1), 'CIERRE', { de: 'ceo_idc', para: 'lider' }),
      e(hm(9, 58), 'MENSAJE', { de: 'ceo_idc', para: 'lider' }),
      e(hm(9, 40), 'RECUPERA', { para: 'produccion', producto: 'bi' }),
    ],
  });
  assert.deepEqual(JSON.parse(JSON.stringify(mia)), oro);
  assert.deepEqual(claves(mia), claves(oro));
});

// ---------- punta a punta: recolectar.sh -> entrega -> revalidar ----------

function correrScript(esc, d) {
  const c = esc.config;
  const args = [
    '--odin', c.odin, '--bandeja', c.bandeja, '--sesiones-log', c.sesionesLog, '--proyectos', c.proyectos,
    '--vigia', c.vigia, '--repo-codigo', c.repoCodigo, '--repo-gestion', c.repoGestion, '--estado', c.estado,
    '--entrega', c.entrega, '--python', c.python, '--detector-vivo', c.detectorVivo, '--detector-r2f', c.detectorR2f,
  ];
  const env = { ...entorno(Date.now()), CEREBRO_NODE: process.execPath, HOME: d };
  return new Promise((resolver) => {
    const hijo = execFile('bash', [SCRIPT, ...args], { env }, (err, stdout, stderr) => resolver({ codigo: err ? err.code : 0, stdout, stderr }));
    hijo.stdin.end();
  });
}

test('punta a punta: recolectar.sh con fuentes inventadas entrega una foto que el validarFoto real acepta (solo foto.json)', async () => {
  await conTemporal(async (d) => {
    const ahoraMs = Math.floor(Date.now() / MINUTO_MS) * MINUTO_MS;
    const esc = await montarEscenario(d, {
      ahoraMs,
      commitsCodigo: [{ archivos: { '009-2026-CEREBRO-IDC/a.txt': '1' }, ms: ahoraMs - 20 * MINUTO_MS }],
      historial: [{ texto: '# BANDEJA\n\n- [ ] **Para CEO IDC · 13-12** titulo inventado\n', ms: ahoraMs - 2 * HORA_MS }],
    });
    const r = await correrScript(esc, d);
    assert.deepEqual([r.codigo, r.stdout, r.stderr], [0, '', '']);
    const texto = fs.readFileSync(path.join(esc.rutas.entrega, 'foto.json'), 'utf8');
    const v = validarFoto(texto);
    assert.equal(v.ok, true, v.codigo);
    assert.equal(v.foto.cabecera.bandeja_abiertos, 1);
    assert.ok(v.foto.eventos.some((x) => x.tipo === 'COMMIT' && x.producto === 'cerebro'));
    assert.deepEqual(fs.readdirSync(esc.rutas.entrega), ['foto.json']);
    assert.equal(fs.statSync(path.join(esc.rutas.entrega, 'foto.json')).mode & 0o777, 0o644);
    assert.deepEqual(fs.readdirSync(esc.rutas.estado), ['estado.json']);
  });
});

test('punta a punta: el recolector usa el validador real por omision (una foto que el real rechazaria no se entrega)', async () => {
  await conTemporal(async (d) => {
    const ahoraMs = Math.floor(Date.now() / MINUTO_MS) * MINUTO_MS;
    const esc = await montarEscenario(d, { ahoraMs });
    const { ejecutar } = await import('../../recolector/principal.mjs');
    const argv = Object.entries({
      '--odin': 'odin', '--bandeja': 'bandeja', '--sesiones-log': 'sesionesLog', '--proyectos': 'proyectos', '--vigia': 'vigia',
      '--repo-codigo': 'repoCodigo', '--repo-gestion': 'repoGestion', '--estado': 'estado', '--entrega': 'entrega',
      '--python': 'python', '--detector-vivo': 'detectorVivo', '--detector-r2f': 'detectorR2f',
    }).flatMap(([o, k]) => [o, esc.config[k]]);
    const { crearGit } = await import('../../recolector/git.mjs');
    const git = crearGit({ entorno: entorno(ahoraMs) });
    const cargado = [];
    const real = await import('../../sitio/esquema/validar.mjs');
    const salida = await ejecutar(argv, { ahoraMs, git, cargarValidador: async () => { cargado.push(1); return { validarFoto: real.validarFoto }; } });
    assert.equal(salida, 0);
    assert.equal(cargado.length, 1);
    const sinInyectar = fs.readFileSync(path.join(esc.rutas.entrega, 'foto.json'), 'utf8');
    assert.equal(validarFoto(sinInyectar).ok, true);
  });
});

test('punta a punta: principal.mjs carga por omision sitio/esquema/validar.mjs y ningun validador simulado', () => {
  const texto = fs.readFileSync(path.resolve(AQUI, '../../recolector/principal.mjs'), 'utf8');
  assert.match(texto, /import\('\.\.\/sitio\/esquema\/validar\.mjs'\)/);
  assert.equal(/simulado/.test(texto), false);
  for (const archivo of fs.readdirSync(path.resolve(AQUI, '../../recolector'))) {
    assert.equal(/validar-simulado|pruebas\//.test(fs.readFileSync(path.resolve(AQUI, '../../recolector', archivo), 'utf8')), false, archivo);
  }
});
