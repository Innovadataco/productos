// [010] Vigia Social como proyecto de DESARROLLO del monitor (sigue `monitor-6`): fila con titulo fijo «Vigía Social», estado del TABLERO, etapa SIN_DATO hasta su
// primer commit en main y despues INTEGRA (sin despliegue). Su carpeta entra por un mapa carpeta -> proyecto SOLO del monitor (`CARPETA_PROYECTO_MONITOR`):
// `PRODUCTOS` y `CARPETA_PRODUCTO` (la lista de la foto `cerebro-2`) NO se amplian, y la foto no se tumba. Un commit de 010 SALE en la tira de eventos y en el historial (orden 30-12-C, sin titulo)
// pero NO en el pulso; su fila no tiene `agentes` ni linea «ahora» (la actividad de sesion se atribuye por la ruta de 002 a 009).
// Datos inventados; la corrida real usa repos git temporales y los validadores REALES.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { derivarMonitor } from '../../recolector/monitor.mjs';
import { recolectar, dependenciasReales } from '../../recolector/recolectar.mjs';
import { crearGit } from '../../recolector/git.mjs';
import { crearUltimosCommits } from '../../recolector/ultimos-commits.mjs';
import { PROYECTO_DE_PRODUCTO, proyectoDeRuta } from '../../recolector/monitor-etapas.mjs';
import { CARPETA_PRODUCTO, PRODUCTOS, CARPETA_PROYECTO_MONITOR, MINUTO_MS, DIA_MS, SEGUNDO_MS } from '../../recolector/constantes.mjs';
import { congelar } from '../../recolector/resultado.mjs';
import { validarFoto } from '../../sitio/esquema/validar.mjs';
import { validarMonitor } from '../../sitio/esquema/validar-monitor.mjs';
import { TITULO_FIJO, LISTAS_MONITOR, MONITOR_VERSION } from '../../sitio/esquema/monitor-esquema.mjs';
import { parsearTablero } from '../../recolector/fuente-tablero.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { crearRepo, confirmar, entorno, fijarRefRemoto, revParse } from './apoyo/repo-git.mjs';
import { montarEscenario, AHORA as AHORA_ESCENARIO } from './apoyo/escenario.mjs';
import './apoyo/sin-rss.mjs';

const AHORA = Date.parse('2027-03-18T16:00:00Z');
const PUNTA = '1d4f8a2c6e90b3175d2a9c48f6e01b73a5c9d824';
const C010 = '010-2026-VIGIA-SOCIAL';
const C009 = '009-2026-CEREBRO-IDC';
const HACE_COMMIT_010 = 9 * 60 + 41;
const HACE_COMMIT_010_VIEJO = 3 * 24 * 60 + 27;
const HACE_COMMIT_009 = 52;
const HACE_ACTIVO_009 = 1307; // el despliegue activo de [009] es anterior a su commit: sin el, la etapa de [009] es SIN_DATO
const TITULO = 'Vigía Social';
const CABECERA = '| Área | Iniciativa | Estado | Próximo hito | Fecha | Bloqueo | Ficha |\n| --- | --- | --- | --- | --- | --- | --- |\n';
const FILA_TABLERO = '| IDC | [010] Vigía Social | Arranque · fase inventada · 07-03 09:40 | — | — | — | x |\n';
const hace = (min) => AHORA - min * MINUTO_MS;
const ultimo = (carpeta, min) => ({ repo: 'codigo', carpeta, ms: hace(min), autoSync: false });
const leidos = ({ commits = [], registros = [] } = {}) => congelar({
  bandeja: [], historial: [], commits: { commits, puntas: { codigo: PUNTA } }, despliegues: [],
  sesiones: { registros, mensajes: [], actividad: {} },
});
const derivar = ({ tablero = [], ultimosCommits, despliegueActivo = null, ...datos } = {}) => derivarMonitor({ leidos: leidos(datos), tablero, ultimosCommits, despliegueActivo, ahoraMs: AHORA });
const fila = (m, id) => m.proyectos.find((p) => p.id === id);
const valida = (m) => { const r = validarMonitor(JSON.stringify(m)); assert.equal(r.ok, true, r.codigo); };
const tableroCon010 = () => parsearTablero(`${CABECERA}${FILA_TABLERO}`, { ahoraMs: AHORA });

// ---- el esquema y las listas ----

test('el esquema: titulo fijo «Vigía Social», [010] en la lista de proyectos y en la publica, sigue monitor-6 y 010 no tiene despliegue', () => {
  assert.equal(TITULO_FIJO['010'], TITULO);
  assert.deepEqual([...LISTAS_MONITOR.proyecto], ['002', '006', '007', '008', '009', '010']);
  assert.deepEqual([...LISTAS_MONITOR.proyecto_publico], ['002', '006', '007', '009', '010'], 'proyecto_publico: lo de siempre mas 010 (solo 008 queda fuera)');
  assert.equal(MONITOR_VERSION, 'monitor-6');
});

test('la lista de la foto NO se amplia: PRODUCTOS y CARPETA_PRODUCTO no traen 010; el mapa del monitor es aparte y coincide con ellos en los cinco de siempre', () => {
  assert.equal(PRODUCTOS.length, 5);
  assert.equal(Object.keys(CARPETA_PRODUCTO).some((c) => c.startsWith('010')), false);
  assert.equal(Object.values(CARPETA_PRODUCTO).some((p) => /vigia/i.test(p)), false);
  assert.equal(CARPETA_PROYECTO_MONITOR[C010], '010');
  for (const [carpeta, producto] of Object.entries(CARPETA_PRODUCTO)) assert.equal(CARPETA_PROYECTO_MONITOR[carpeta], PROYECTO_DE_PRODUCTO[producto], carpeta);
  assert.deepEqual(Object.keys(CARPETA_PROYECTO_MONITOR), [...Object.keys(CARPETA_PRODUCTO), C010]);
  assert.equal(Object.values(PROYECTO_DE_PRODUCTO).includes('010'), false, 'el mapa por producto de la foto tampoco');
});

test('el validador: una fila [010] con titulo fijo pasa; con otro titulo, con etapa DESPLIEGUE o con version no pasa', () => {
  const m = JSON.parse(JSON.stringify(derivar({ tablero: tableroCon010(), ultimosCommits: [ultimo(C010, HACE_COMMIT_010)] }).monitor));
  valida(m);
  const con = (cambio) => { const c = JSON.parse(JSON.stringify(m)); cambio(fila(c, '010')); return validarMonitor(JSON.stringify(c)); };
  assert.deepEqual(con((p) => { p.titulo = 'Otro nombre'; }), { ok: false, codigo: 'CONDICION' });
  assert.deepEqual(con((p) => { p.etapa = { valor: 'DESPLIEGUE', origen: 'dato', hace_min: 3 }; }), { ok: false, codigo: 'CONDICION' });
  assert.deepEqual(con((p) => { p.version = '7f3a9c1d52be'; }), { ok: false, codigo: 'CONDICION' });
  assert.equal(con((p) => { p.titulo = null; }).ok, true, 'un titulo null siempre fue valido');
});

// ---- la fila de desarrollo ----

test('el monitor trae SEIS filas de desarrollo y [010] sale con codigo, titulo fijo, area IDC y sin version', () => {
  const { monitor } = derivar();
  assert.deepEqual(monitor.proyectos.map((p) => p.id), ['002', '006', '007', '008', '009', '010']);
  assert.deepEqual(
    { id: fila(monitor, '010').id, codigo: fila(monitor, '010').codigo, area: fila(monitor, '010').area, titulo: fila(monitor, '010').titulo, version: fila(monitor, '010').version },
    { id: '010', codigo: '[010]', area: 'IDC', titulo: TITULO, version: null },
  );
  valida(monitor);
});

test('[010] con fila en el TABLERO sale UNA vez (no duplicada), con el estado del TABLERO: «Arranque · fase inventada» es EN_CURSO, y su fecha', () => {
  const tablero = tableroCon010();
  assert.equal(tablero.length, 1);
  const { monitor } = derivar({ tablero });
  assert.equal(monitor.proyectos.filter((p) => p.codigo === '[010]').length, 1);
  assert.equal(new Set(monitor.proyectos.map((p) => p.id)).size, monitor.proyectos.length, 'ids unicos');
  assert.equal(fila(monitor, '010').estado, 'EN_CURSO');
  assert.equal(fila(monitor, '010').fecha, '2027-03-07');
  valida(monitor);
});

test('[010] sin fila en el TABLERO ni actividad queda EN_PAUSA (respaldo de siempre) y sigue siendo valida', () => {
  const { monitor } = derivar();
  assert.equal(fila(monitor, '010').estado, 'EN_PAUSA');
  assert.equal(fila(monitor, '010').fecha, null);
  valida(monitor);
});

test('etapa de [010]: sin commit SIN_DATO; con su primer commit en main INTEGRA con la antiguedad del ultimo (sin ventana de 24 h)', () => {
  assert.deepEqual(fila(derivar().monitor, '010').etapa, { valor: null, origen: 'sin_dato', hace_min: null });
  assert.deepEqual(fila(derivar({ ultimosCommits: [] }).monitor, '010').etapa, { valor: null, origen: 'sin_dato', hace_min: null });
  const reciente = derivar({ ultimosCommits: [ultimo(C010, HACE_COMMIT_010)] }).monitor;
  assert.deepEqual(fila(reciente, '010').etapa, { valor: 'INTEGRA', origen: 'dato', hace_min: HACE_COMMIT_010 });
  const viejo = derivar({ ultimosCommits: [ultimo(C010, HACE_COMMIT_010_VIEJO)] }).monitor;
  assert.deepEqual(fila(viejo, '010').etapa, { valor: 'INTEGRA', origen: 'dato', hace_min: HACE_COMMIT_010_VIEJO });
  valida(reciente);
  valida(viejo);
});

test('un commit de [010] es de [010]: no mueve la etapa de ningun otro proyecto, ni uno de otro proyecto la de [010]', () => {
  const m = derivar({ ultimosCommits: [ultimo(C010, HACE_COMMIT_010), ultimo(C009, HACE_COMMIT_009)], despliegueActivo: { ms: hace(HACE_ACTIVO_009) } }).monitor;
  assert.deepEqual(fila(m, '009').etapa, { valor: 'INTEGRA', origen: 'dato', hace_min: HACE_COMMIT_009 });
  assert.deepEqual(fila(m, '010').etapa, { valor: 'INTEGRA', origen: 'dato', hace_min: HACE_COMMIT_010 });
  for (const id of ['002', '006', '007', '008']) assert.equal(fila(m, id).etapa.valor, null, id);
  const solo009 = derivar({ ultimosCommits: [ultimo(C009, HACE_COMMIT_009)], despliegueActivo: { ms: hace(HACE_ACTIVO_009) } }).monitor;
  assert.equal(fila(solo009, '010').etapa.valor, null);
});

test('un commit futuro, de auto-sync o de otro repo en la carpeta de [010] no cuenta; un commit de 24 h (sin la lista del ultimo) si da INTEGRA', () => {
  for (const c of [{ ...ultimo(C010, 0), ms: AHORA + 1 }, { ...ultimo(C010, 5), autoSync: true }, { ...ultimo(C010, 5), repo: 'gestion' }]) {
    assert.equal(fila(derivar({ ultimosCommits: [c] }).monitor, '010').etapa.valor, null, JSON.stringify(c));
  }
  const respaldo = derivar({ commits: [ultimo(C010, HACE_COMMIT_010)] }).monitor;
  assert.deepEqual(fila(respaldo, '010').etapa, { valor: 'INTEGRA', origen: 'dato', hace_min: HACE_COMMIT_010 });
});

test('010 entra a la tira (un evento COMMIT «010» mas, sin titulo) pero NO al pulso, y su fila no tiene agentes ni «ahora»', () => {
  const sin = derivar({ commits: [ultimo(C009, HACE_COMMIT_009)] }).monitor;
  const con = derivar({ commits: [ultimo(C009, HACE_COMMIT_009), ultimo(C010, HACE_COMMIT_010)] }).monitor;
  assert.deepEqual(con.pulso, sin.pulso);
  assert.deepEqual(con.eventos.filter((e) => e.proyecto !== '010').map((e) => ({ ...e, id: undefined })), sin.eventos.map((e) => ({ ...e, id: undefined })), 'los demas eventos, iguales');
  assert.deepEqual(con.eventos.filter((e) => e.proyecto === '010').map((e) => [e.tipo, e.titulo, e.hace_min]), [['COMMIT', null, HACE_COMMIT_010]]);
  assert.equal(proyectoDeRuta(`/x/${C010}/a.mjs`), null, 'la sesion que edita su carpeta no se atribuye a 010');
  assert.equal(fila(con, '010').agentes, 0);
  assert.equal(fila(con, '010').ahora, null);
});

// ---- el lector del ultimo commit ----

test('el lector del ultimo commit lee por omision tambien la carpeta de [010] (sin ella en main es «sin commit»; con ella, su hora)', async () => {
  await conTemporal(async (d) => {
    const AHORA_GIT = 1_800_004_127 * SEGUNDO_MS; // en segundos exactos: git guarda la hora del commit en segundos
    const git = crearGit({ entorno: entorno(AHORA_GIT) });
    const ruta = crearRepo(path.join(d, 'codigo'));
    confirmar(ruta, { archivos: { 'base.txt': 'b' }, mensaje: 'base', ms: AHORA_GIT - 30 * DIA_MS });
    fijarRefRemoto(ruta, 'origin/main', revParse(ruta, 'HEAD'));
    const leer = crearUltimosCommits({ git, repo: { ruta, ref: 'origin/main' } });
    assert.deepEqual((await leer(AHORA_GIT)).valor, []);
    const cuando = AHORA_GIT - 5 * DIA_MS - 13 * MINUTO_MS;
    confirmar(ruta, { archivos: { [`${C010}/leeme.txt`]: 'x' }, mensaje: 'cambio inventado', ms: cuando });
    fijarRefRemoto(ruta, 'origin/main', revParse(ruta, 'HEAD'));
    assert.deepEqual((await leer(AHORA_GIT)).valor, [{ repo: 'codigo', carpeta: C010, ms: cuando, autoSync: false }]);
  });
});

// ---- la corrida real con los validadores reales ----

const git = crearGit({ entorno: entorno(AHORA_ESCENARIO) });
const tm = (min) => AHORA_ESCENARIO - min * MINUTO_MS;

async function correr(d, { commitsCodigo = [], tablero = null } = {}) {
  const esc = await montarEscenario(d, { ahoraMs: AHORA_ESCENARIO, commitsCodigo });
  let config = esc.config;
  if (tablero !== null) {
    const archivo = path.join(d, 'TABLERO.md');
    fs.writeFileSync(archivo, tablero);
    config = { ...config, tablero: archivo };
  }
  // el despliegue activo de [009], inyectado (anterior a sus commits): [010] no lo necesita, [009] si para tener etapa
  const deps = { ...dependenciasReales({ config, validarFoto, git, registrar: () => {} }), leerDespliegueActivo: async () => ({ ok: true, valor: { ms: tm(HACE_ACTIVO_009), producto: 'cerebro', sha12: '3c9e7a1d5b42' } }) };
  const r = await recolectar({ config, ahoraMs: AHORA_ESCENARIO, deps });
  assert.equal(r.ok, true, JSON.stringify(r));
  const foto = fs.readFileSync(path.join(esc.rutas.entrega, 'foto.json'), 'utf8');
  const monitor = fs.readFileSync(path.join(esc.rutas.entrega, 'monitor.json'), 'utf8');
  assert.equal(validarFoto(foto).ok, true, 'el validador REAL de la foto acepta lo publicado');
  assert.equal(validarMonitor(monitor).ok, true, 'el validador REAL del monitor acepta lo publicado');
  return { foto: JSON.parse(foto), monitor: JSON.parse(monitor) };
}

test('corrida real: un commit que toca la carpeta de [010] NO tumba la foto ni el monitor; [010] queda INTEGRA', async () => {
  await conTemporal(async (d) => {
    const { foto, monitor } = await correr(d, {
      commitsCodigo: [{ archivos: { [`${C010}/leeme.txt`]: 'x' }, ms: tm(HACE_COMMIT_010), mensaje: 'cambio inventado' }],
    });
    assert.deepEqual(fila(monitor, '010').etapa, { valor: 'INTEGRA', origen: 'dato', hace_min: HACE_COMMIT_010 });
    assert.equal(monitor.proyectos.length, 6);
    assert.equal(new Set(monitor.proyectos.map((p) => p.id)).size, 6, 'sin duplicados');
    assert.equal(JSON.stringify(foto).includes('VIGIA'), false, 'la foto no sabe de 010');
  });
});

test('corrida real: un commit de 3 dias en la carpeta de [010] (fuera de la ventana de 24 h) tambien deja INTEGRA', async () => {
  await conTemporal(async (d) => {
    const { monitor } = await correr(d, {
      commitsCodigo: [{ archivos: { [`${C010}/leeme.txt`]: 'x' }, ms: tm(HACE_COMMIT_010_VIEJO), mensaje: 'cambio inventado' }],
    });
    assert.deepEqual(fila(monitor, '010').etapa, { valor: 'INTEGRA', origen: 'dato', hace_min: HACE_COMMIT_010_VIEJO });
  });
});

test('corrida real: sin commit en la carpeta de [010], SIN_DATO; y los otros proyectos no cambian por tener a [010] al lado', async () => {
  await conTemporal(async (d) => {
    const { monitor } = await correr(d, {
      commitsCodigo: [{ archivos: { [`${C009}/x.txt`]: 'x' }, ms: tm(HACE_COMMIT_009), mensaje: 'cambio inventado' }],
    });
    assert.deepEqual(fila(monitor, '010').etapa, { valor: null, origen: 'sin_dato', hace_min: null });
    assert.deepEqual(fila(monitor, '009').etapa, { valor: 'INTEGRA', origen: 'dato', hace_min: HACE_COMMIT_009 });
  });
});

test('corrida real con el TABLERO: la fila [010] «Arranque · fase inventada» sale una sola vez, EN_CURSO, con el titulo fijo, y las seis filas pasan el validador', async () => {
  await conTemporal(async (d) => {
    const { monitor } = await correr(d, { tablero: `${CABECERA}${FILA_TABLERO}| IDC | [009] Cerebro inventado | En curso · 06-01 08:10 | — | — | — | x |\n` });
    assert.equal(monitor.proyectos.filter((p) => p.id === '010').length, 1);
    assert.equal(monitor.proyectos.filter((p) => p.codigo === '[010]').length, 1);
    assert.deepEqual({ estado: fila(monitor, '010').estado, titulo: fila(monitor, '010').titulo }, { estado: 'EN_CURSO', titulo: TITULO });
    assert.equal(monitor.proyectos.filter((p) => ['002', '006', '007', '008', '009', '010'].includes(p.id)).length, 6);
  });
});

test('corrida real: un commit de 010 en las ultimas 24 h agrega UN evento COMMIT «010» al monitor, no cambia el pulso y la foto lo trae como antes (COMMIT sin producto)', async () => {
  await conTemporal(async (d) => {
    const base = await correr(d, { commitsCodigo: [{ archivos: { [`${C009}/x.txt`]: 'x' }, ms: tm(HACE_COMMIT_009), mensaje: 'cambio inventado' }] });
    await conTemporal(async (d2) => {
      const con = await correr(d2, { commitsCodigo: [
        { archivos: { [`${C009}/x.txt`]: 'x' }, ms: tm(HACE_COMMIT_009), mensaje: 'cambio inventado' },
        { archivos: { [`${C010}/y.txt`]: 'y' }, ms: tm(HACE_COMMIT_010), mensaje: 'otro cambio inventado' },
      ] });
      assert.deepEqual(con.monitor.eventos.filter((e) => e.proyecto !== '010').map((e) => ({ ...e, id: undefined })), base.monitor.eventos.map((e) => ({ ...e, id: undefined })));
      assert.deepEqual(con.monitor.pulso, base.monitor.pulso);
      assert.deepEqual(con.monitor.eventos.filter((e) => e.proyecto === '010').map((e) => [e.tipo, e.titulo, e.hace_min]), [['COMMIT', null, HACE_COMMIT_010]]);
      assert.equal(validarMonitor(JSON.stringify(con.monitor)).ok, true);
      const sinProducto = (foto) => foto.eventos.filter((e) => e.tipo === 'COMMIT' && e.repo === 'codigo' && e.producto === null).length;
      assert.deepEqual([sinProducto(base.foto), sinProducto(con.foto)], [0, 1], 'en la foto, el commit de 010 es un COMMIT sin producto (como hoy)');
    });
  });
});
