// foto.json y monitor.json se sirven sin login: ningun texto escrito por una sesion llega a ellos.
// (1) De punta a punta, con fuentes inventadas marcadas, la foto y el monitor que el recolector arma y entrega
// no llevan ningun marcador. (2) El esquema RECHAZA el texto de sesion puesto a mano en cada campo (la defensa
// es el validador, no solo el armador). (3) Un area desconocida del TABLERO sale sin titulo.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { recolectar, dependenciasReales } from '../../recolector/recolectar.mjs';
import { crearGit } from '../../recolector/git.mjs';
import { derivarMonitor } from '../../recolector/monitor.mjs';
import { derivarProgramadas } from '../../recolector/monitor-programadas.mjs';
import { NOMBRES_PROGRAMADAS } from '../../sitio/esquema/herramientas.mjs';
import { TITULO_FIJO } from '../../sitio/esquema/monitor-esquema.mjs';
import { leerDetalle } from '../../recolector/integraciones.mjs';
import { validarFoto } from '../../sitio/esquema/validar.mjs';
import { validarMonitor } from '../../sitio/esquema/validar-monitor.mjs';
import { NOMBRE_ROL, MINUTO_MS, HORA_MS, SEGUNDO_MS } from '../../recolector/constantes.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { entorno } from './apoyo/repo-git.mjs';
import { montarEscenario, AHORA } from './apoyo/escenario.mjs';
import { asistente, herramienta, texto, enviar, entrante } from './apoyo/transcripcion.mjs';
import './apoyo/sin-rss.mjs';

const git = crearGit({ entorno: entorno(AHORA) });
const RUTA_009 = '/x/009-2026-CEREBRO-IDC/recolector/a.mjs';
const MARCADORES = ['MARCA-SESION-7Q', 'MARCA-BANDEJA-7Q', 'MARCA-CUERPO-7Q', 'MARCA-COMMIT-7Q', 'MARCA-GESTION-7Q', 'MARCA-MSG-7Q', 'MARCA-ENTRANTE-7Q',
  'MARCA-CMD-7Q', 'MARCA-GIT-7Q', 'MARCAHERRAMIENTA7Q', 'MARCA-AREA-7Q', 'MARCA-OTRA-7Q'];
const BANDEJA = '# BANDEJA\n\n- [ ] **Para Líder de Fábrica · 15-01 09:30** MARCA-BANDEJA-7Q titulo inventado\n  MARCA-CUERPO-7Q cuerpo inventado\n'
  + '- [x] **Para CEO IDC · 15-01 09:31** MARCA-BANDEJA-7Q cerrado inventado\n  MARCA-CUERPO-7Q otro cuerpo\n';
const TABLERO = '| Area | Iniciativa | Estado | Proximo hito | Fecha | Bloqueo | Ficha |\n|---|---|---|---|---|---|---|\n'
  + '| IDC | Negocio inventado | En curso | x | 10-ene | - | - |\n| CGR | MARCA-AREA-7Q estudio | En curso | x | 10-ene | - | - |\n| ZZZ | MARCA-OTRA-7Q | En curso | x | 10-ene | - | - |\n';
const SIN_DESPLIEGUES = () => async () => ({ ok: true, valor: [] });

/** Corre el recolector real sobre fuentes inventadas y marcadas; devuelve foto.json y monitor.json entregados. */
async function correr(d) {
  const t = (min) => AHORA - min * MINUTO_MS;
  const esc = await montarEscenario(d, {
    ahoraMs: AHORA,
    historial: [{ texto: BANDEJA, ms: t(20) }],
    sesionesLog: ['2027-01-15 09:00:00 ROL s-dev desarrollo_cerebro'],
    transcripciones: [{
      id: 's-dev', edadMin: 1, lineas: [
        asistente('s-dev', t(8), [texto('MARCA-SESION-7Q ultima frase de la sesion')]),
        asistente('s-dev', t(7), [herramienta('Bash', { command: 'git commit -m MARCA-GIT-7Q' })]),
        asistente('s-dev', t(6), [herramienta('Bash', { command: 'gh pr view 42 --comments MARCA-CMD-7Q' })]),
        asistente('s-dev', t(5), [herramienta('mcp__telegram__MARCAHERRAMIENTA7Q', { chat_id: 123 })]),
        asistente('s-dev', t(4), [enviar('Fábrica Cerebro', 'MARCA-MSG-7Q')]),
        entrante('s-dev', t(3), 'MARCA-ENTRANTE-7Q'),
        asistente('s-dev', t(2), [herramienta('Edit', { file_path: RUTA_009 })]),
        asistente('s-dev', t(1), [herramienta('MARCAHERRAMIENTA7Q', { file_path: RUTA_009 })]),
      ],
    }],
    commitsCodigo: [{ archivos: { '009-2026-CEREBRO-IDC/x.txt': 'x' }, ms: t(10), mensaje: 'MARCA-COMMIT-7Q cambio inventado' }],
    commitsGestion: [{ archivos: { 'g.txt': 'g' }, ms: t(11), mensaje: 'MARCA-GESTION-7Q' }],
  });
  const tablero = path.join(d, 'TABLERO.md');
  fs.writeFileSync(tablero, TABLERO);
  const config = { ...esc.config, tablero, integracionDetalle: leerDetalle('si') };
  const base = dependenciasReales({ config, validarFoto, git, registrar: () => {} });
  const r = await recolectar({ config, ahoraMs: AHORA, deps: { ...base, leerDespliegues: SIN_DESPLIEGUES() } });
  assert.equal(r.ok, true, JSON.stringify(r));
  return {
    foto: fs.readFileSync(path.join(esc.rutas.entrega, 'foto.json'), 'utf8'),
    monitor: fs.readFileSync(path.join(esc.rutas.entrega, 'monitor.json'), 'utf8'),
  };
}

test('punta a punta: ningun marcador de sesion, BANDEJA, commit, comando ni mensaje llega a foto.json ni a monitor.json', async () => {
  await conTemporal(async (d) => {
    const { foto, monitor } = await correr(d);
    assert.equal(validarFoto(foto).ok, true);
    assert.equal(validarMonitor(monitor).ok, true);
    for (const m of MARCADORES) {
      assert.equal(foto.includes(m), false, `foto: ${m}`);
      assert.equal(monitor.includes(m), false, `monitor: ${m}`);
    }
    assert.doesNotMatch(foto, /MARCA/);
    assert.doesNotMatch(monitor, /MARCA/);
  });
});

test('punta a punta: ultima_hora se conserva aunque ultima_texto sea null, y la herramienta sale de la lista cerrada', async () => {
  await conTemporal(async (d) => {
    const { foto, monitor } = await correr(d);
    const f = JSON.parse(foto);
    assert.match(f.nodos.desarrollo_cerebro.ultima_hora, /^[0-2][0-9]:[0-5][0-9]$/);
    assert.equal(f.nodos.desarrollo_cerebro.ultima_texto, null);
    for (const nodo of Object.values(f.nodos)) if ('ultima_texto' in nodo) assert.equal(nodo.ultima_texto, null);
    assert.equal(f.bandeja.length, 1);
    assert.deepEqual([f.bandeja[0].titulo, f.bandeja[0].cuerpo], [null, null]);
    for (const e of f.eventos.filter((x) => x.tipo !== 'DESPLIEGUE')) assert.deepEqual([e.texto, e.detalle], [null, null], e.tipo);
    for (const e of f.eventos.filter((x) => x.tipo === 'INTEGRACION')) assert.ok(['gh pr view', 'otra'].includes(e.herramienta), e.herramienta);
    for (const e of f.eventos.filter((x) => x.para_nombre !== null)) assert.ok(Object.values(NOMBRE_ROL).includes(e.para_nombre), e.para_nombre);
    const ahora = JSON.parse(monitor).proyectos.find((p) => p.id === '009').ahora;
    assert.notEqual(ahora, null);
    assert.ok(['Edit', 'Bash', 'MCP', 'otra'].includes(ahora.herramienta), ahora.herramienta);
  });
});

// ---- el esquema rechaza el texto de sesion puesto a mano ----
const FOTO_BASE = JSON.parse(fs.readFileSync(new URL('../fixtures/foto.ficticio.json', import.meta.url), 'utf8'));
const MONITOR_BASE = JSON.parse(fs.readFileSync(new URL('../esquema/fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8'));
const clonar = (x) => JSON.parse(JSON.stringify(x));
const EVENTO_NULO = { hora: '10:00', tipo: 'MENSAJE', de: 'ceo_idc', para: 'lider', repo: null, producto: null, cantidad: null, texto: null, detalle: null, herramienta: null, objetivo: null, para_nombre: null };
const TIPOS = {
  MENSAJE: {}, CIERRE: {}, COMMIT: { de: 'desarrollo_cerebro', para: 'github', repo: 'codigo', cantidad: 1 },
  SESION: { de: 'lider', para: null }, SESION_MSG: { de: 'lider', para: 'fabrica_cerebro', para_nombre: 'Fábrica Cerebro' },
  INTEGRACION: { de: 'lider', para: 'github', herramienta: 'gh pr view' },
};
const eventoFoto = (tipo, campo, valor) => ({ ...EVENTO_NULO, ...TIPOS[tipo], tipo, [campo]: valor });
const fotoCon = (evento) => JSON.stringify({ ...clonar(FOTO_BASE), eventos: [evento] });

test('esquema: la base de las pruebas de rechazo es valida', () => {
  assert.equal(validarFoto(JSON.stringify(FOTO_BASE)).ok, true);
  for (const tipo of Object.keys(TIPOS)) assert.equal(validarFoto(fotoCon(eventoFoto(tipo, 'texto', null))).ok, true, tipo);
  assert.equal(validarMonitor(JSON.stringify(MONITOR_BASE)).ok, true);
});

for (const nodo of Object.keys(FOTO_BASE.nodos).filter((n) => 'ultima_texto' in FOTO_BASE.nodos[n])) {
  test(`esquema: nodos.${nodo}.ultima_texto con texto se rechaza y con null (y hora) se acepta`, () => {
    const f = clonar(FOTO_BASE);
    f.nodos[nodo].ultima_hora = '10:00';
    f.nodos[nodo].ultima_texto = null;
    assert.equal(validarFoto(JSON.stringify(f)).ok, true, 'hora sin texto');
    f.nodos[nodo].ultima_texto = 'MARCA-SESION-7Q';
    assert.equal(validarFoto(JSON.stringify(f)).ok, false);
  });
}

for (const campo of ['titulo', 'cuerpo']) {
  test(`esquema: bandeja[].${campo} con texto se rechaza`, () => {
    const f = clonar(FOTO_BASE);
    f.bandeja[0].titulo = null;
    f.bandeja[0].cuerpo = null;
    assert.equal(validarFoto(JSON.stringify(f)).ok, true);
    f.bandeja[0][campo] = 'MARCA-BANDEJA-7Q';
    assert.equal(validarFoto(JSON.stringify(f)).ok, false);
  });
}

for (const tipo of Object.keys(TIPOS)) {
  for (const campo of ['texto', 'detalle']) {
    test(`esquema: eventos[].${campo} de ${tipo} con texto se rechaza`, () => {
      assert.equal(validarFoto(fotoCon(eventoFoto(tipo, campo, 'MARCA-SESION-7Q'))).ok, false);
    });
  }
}

test('esquema: DESPLIEGUE conserva su texto de sha corto y rechaza otro', () => {
  const despliegue = (t) => ({ ...EVENTO_NULO, tipo: 'DESPLIEGUE', de: null, para: null, repo: 'cerebro', producto: 'cerebro', texto: t });
  assert.equal(validarFoto(fotoCon(despliegue('0123456789ab'))).ok, true);
  assert.equal(validarFoto(fotoCon(despliegue('MARCA-SESION-7Q'))).ok, false);
});

test('esquema: eventos[].herramienta solo de la lista cerrada', () => {
  for (const ok of ['gh pr view', 'gh api', 'ssh', 'wrangler pages deploy', 'telegram', 'otra', 'get_message']) assert.equal(validarFoto(fotoCon(eventoFoto('INTEGRACION', 'herramienta', ok))).ok, true, ok);
  for (const mal of ['MARCAHERRAMIENTA7Q', 'mcp__telegram__MARCAHERRAMIENTA7Q', 'gh pr view MARCA', 'git commit -m MARCA-GIT-7Q']) assert.equal(validarFoto(fotoCon(eventoFoto('INTEGRACION', 'herramienta', mal))).ok, false, mal);
});

test('esquema: eventos[].objetivo solo un numero cerrado (PR); cualquier otro texto se rechaza', () => {
  const con = (v) => validarFoto(fotoCon(eventoFoto('INTEGRACION', 'objetivo', v))).ok;
  assert.equal(con('42'), true);
  assert.equal(con(null), true);
  for (const mal of ['MARCA-OBJ-7Q', 'host-inventado.example', 'a@b.example', 'org/repo', '4 2']) assert.equal(con(mal), false, mal);
});

test('esquema: eventos[].para_nombre solo nombres de rol; otro valor se rechaza', () => {
  const con = (v) => validarFoto(fotoCon(eventoFoto('SESION_MSG', 'para_nombre', v))).ok;
  for (const nombre of Object.values(NOMBRE_ROL)) assert.equal(con(nombre), true, nombre);
  assert.equal(con(null), true);
  for (const mal of ['MARCA-NOMBRE-7Q', 'Sin identificar']) assert.equal(con(mal), false, mal);
});

// ---- monitor ----
const monitorCon = (cambio) => JSON.stringify(cambio(clonar(MONITOR_BASE)));
const eventoMonitor = (tipo, titulo) => ({ id: 'e001', hace_min: 1, proyecto: null, tipo, titulo, de: null, para: null, origen: 'dato' });

test('esquema monitor: eventos[].titulo solo en CONSUMO_ANORMAL (plantilla) y DESPLIEGUE; el resto null', () => {
  const con = (tipo, titulo) => validarMonitor(monitorCon((m) => ({ ...m, eventos: [eventoMonitor(tipo, titulo)] }))).ok;
  assert.equal(con('CONSUMO_ANORMAL', 'Consumo anormal · 5,2× su promedio por hora'), true);
  assert.equal(con('DESPLIEGUE', 'Despliegue verificado'), true);
  for (const tipo of ['MENSAJE', 'COMMIT', 'CI', 'TAREA', 'DECISION', 'PROGRAMADA', 'SESION_MSG', 'DESPLIEGUE']) {
    assert.equal(con(tipo, null), true, `${tipo} null`);
    assert.equal(con(tipo, 'MARCA-SESION-7Q'), false, `${tipo} con texto`);
  }
  assert.equal(con('CONSUMO_ANORMAL', 'MARCA-SESION-7Q'), false);
  assert.equal(con('CONSUMO_ANORMAL', null), false, 'la alerta lleva su plantilla');
});

test('esquema monitor: proyectos[].titulo con texto fuera de IDC/INV se rechaza (CGR con null se acepta)', () => {
  const area = (a, titulo) => validarMonitor(monitorCon((m) => ({ ...m, proyectos: [{ ...m.proyectos.find((p) => p.area === 'IDC' && p.id === 'i1'), area: a, titulo }], eventos: [] }))).ok;
  assert.equal(area('IDC', 'Negocio inventado'), false, 'IDC solo con el titulo fijo de su codigo (ver la prueba de la lista fija)');
  assert.equal(area('CGR', null), true);
  assert.equal(area('CGR', 'MARCA-AREA-7Q'), false);
  assert.equal(area('IDC', null), true);
});

test('esquema monitor: proyectos[].ahora.herramienta y objetivo de lista cerrada; otro texto se rechaza', () => {
  const ahora = (herramienta, objetivo) => validarMonitor(monitorCon((m) => ({
    ...m, proyectos: m.proyectos.map((p) => (p.id === '009' ? { ...p, ahora: { rol: 'Desarrollo Cerebro', herramienta, objetivo, origen: 'dato' } } : p)),
  }))).ok;
  assert.equal(ahora('Edit', null), true);
  assert.equal(ahora('git commit', null), true);
  assert.equal(ahora('Agent', 'planner'), true);
  assert.equal(ahora('Bash', '42'), true);
  assert.equal(ahora('MARCAHERRAMIENTA7Q', null), false);
  assert.equal(ahora('Edit', 'MARCA-OBJ-7Q'), false);
  assert.equal(ahora('Agent', 'diff'), false);
});

// ---- area desconocida: lista blanca ----
test('monitor: solo INV (su categoria) conserva titulo del TABLERO; IDC sale con el titulo fijo de su codigo o null; CGR y cualquier otra area, null', () => {
  const leidos = { sesiones: { registros: [], actividad: {}, mensajes: [] }, commits: { commits: [] }, bandeja: [], historial: [], despliegues: [] };
  const fila = (area, titulo) => ({ area, codigo: '', titulo, estado: 'EN_CURSO', fecha: null });
  const { monitor } = derivarMonitor({
    leidos, ahoraMs: AHORA,
    tablero: [fila('IDC', 'Negocio inventado'), fila('INV', 'Ahorro 1'), fila('CGR', 'MARCA-AREA-7Q'), fila('ZZZ', 'MARCA-OTRA-7Q')],
  });
  const por = (a) => monitor.proyectos.filter((p) => p.area === a).map((p) => p.titulo);
  assert.deepEqual(por('INV'), ['Ahorro 1']);
  assert.deepEqual(por('IDC').filter((t) => t !== null && t !== 'Inversiones' && !Object.values(TITULO_FIJO).includes(t)), [], 'ningun titulo del TABLERO');
  assert.deepEqual(por('CGR'), [null]);
  assert.equal(JSON.stringify(monitor).includes('MARCA'), false);
  assert.deepEqual(monitor.proyectos.filter((p) => !['IDC', 'INV', 'CGR'].includes(p.area)).map((p) => p.titulo), [null]);
});

test('listas cerradas: los nombres de rol del esquema son los del recolector y la herramienta desconocida no pasa', async () => {
  const { NOMBRES_ROL, esHerramientaAhora, esHerramientaPublica, HERRAMIENTA_OTRA } = await import('../../sitio/esquema/herramientas.mjs');
  assert.deepEqual([...NOMBRES_ROL], Object.values(NOMBRE_ROL));
  assert.equal(esHerramientaPublica('mcp__telegram__x'), false);
  assert.equal(esHerramientaAhora('Edit', new Set()), true);
  assert.equal(esHerramientaAhora('MARCAHERRAMIENTA7Q', new Set()), false);
  assert.equal(esHerramientaAhora(HERRAMIENTA_OTRA, new Set()), true);
});

test('fuente-tablero: un area desconocida no hereda IDC (que conserva su titulo): pasa a CGR y sale sin titulo', async () => {
  const { parsearTablero } = await import('../../recolector/fuente-tablero.mjs');
  const filas = parsearTablero(TABLERO, { ahoraMs: AHORA });
  const porTitulo = (t) => filas.find((f) => f.titulo.includes(t));
  assert.equal(porTitulo('MARCA-OTRA-7Q').area, 'CGR', 'ZZZ pasa a CGR');
  assert.equal(porTitulo('Negocio inventado').area, 'IDC');
  const { monitor } = derivarMonitor({
    leidos: { sesiones: { registros: [], actividad: {}, mensajes: [] }, commits: { commits: [] }, bandeja: [], historial: [], despliegues: [] }, tablero: filas, ahoraMs: AHORA,
  });
  assert.equal(JSON.stringify(monitor).includes('MARCA'), false);
  assert.equal(validarMonitor(JSON.stringify(monitor)).ok, true);
});

// ---- revisores: fecha de la BANDEJA con su formato real, y roles del monitor de lista cerrada ----
const FECHAS_REALES = ['15-01', '15-01 09:30', '2027-01-15 09:30', '2027-01-15'];
const FECHAS_LIBRES = ['MARCA-FECHA-7Q', 'ayer por la tarde', '15-01 MARCA', '15/01', '15-01 9:30', '32-13', '15-01 25:61', '15-01 09:30 MARCA', ''];

test('esquema: bandeja[].fecha solo con el formato real de la BANDEJA (dd-mm, dd-mm hh:mm, aaaa-mm-dd hh:mm) o null', () => {
  const con = (fecha) => { const f = clonar(FOTO_BASE); f.bandeja[0].fecha = fecha; return validarFoto(JSON.stringify(f)).ok; };
  for (const ok of [...FECHAS_REALES, null]) assert.equal(con(ok), true, String(ok));
  for (const mal of FECHAS_LIBRES) assert.equal(con(mal), false, mal);
});

test('armador: bandeja[].fecha sale solo si cumple el formato; texto libre en la fecha sale null', async () => {
  const { itemDeFoto } = await import('../../recolector/foto.mjs');
  const item = (fecha) => ({ de: null, para: 'lider', clave: 'k', fecha, titulo: 'x', cuerpo: 'y' });
  for (const ok of FECHAS_REALES) assert.equal(itemDeFoto(item(ok)).fecha, ok, ok);
  for (const mal of FECHAS_LIBRES) assert.equal(itemDeFoto(item(mal)).fecha, null, mal);
});

const monitorConEvento = (campo, valor) => validarMonitor(monitorCon((m) => ({ ...m, eventos: [{ ...eventoMonitor('MENSAJE', null), [campo]: valor }] }))).ok;
const monitorConAhora = (rol) => validarMonitor(monitorCon((m) => ({
  ...m, proyectos: m.proyectos.map((p) => (p.id === '009' ? { ...p, ahora: { rol, herramienta: 'Edit', objetivo: null, origen: 'dato' } } : p)),
}))).ok;

for (const campo of ['de', 'para']) {
  test(`esquema monitor: eventos[].${campo} solo nombre de rol de la lista cerrada, Otras o null`, () => {
    for (const ok of [...Object.values(NOMBRE_ROL), 'Otras', null]) assert.equal(monitorConEvento(campo, ok), true, String(ok));
    for (const mal of ['MARCA-ROL-7Q', 'sesion s-dev', 'ceo_idc', 'Dev Cualquiera']) assert.equal(monitorConEvento(campo, mal), false, mal);
  });
}

test('esquema monitor: proyectos[].ahora.rol solo nombre de rol de la lista cerrada o null', () => {
  for (const ok of [...Object.values(NOMBRE_ROL), null]) assert.equal(monitorConAhora(ok), true, String(ok));
  for (const mal of ['MARCA-ROL-7Q', 'sesion s-dev', 'Otras', 'desarrollo_cerebro']) assert.equal(monitorConAhora(mal), false, mal);
});

// ---- decision de Fabrica (security A1 y A2): titulo de IDC por lista fija por codigo; programadas por lista blanca ----
const PAGO_HOSTIL = 'Pago 451.237 a proveedor';
const LEIDOS_VACIOS = { sesiones: { registros: [], actividad: {}, mensajes: [] }, commits: { commits: [] }, bandeja: [], historial: [], despliegues: [] };
const proyectoCon = (cambio) => validarMonitor(monitorCon((m) => ({
  ...m, eventos: [], proyectos: m.proyectos.map((p) => (p.id === cambio.id ? { ...p, ...cambio.campos } : p)),
}))).ok;

test('armador: el titulo de IDC sale de la lista fija por codigo; un codigo conocido o desconocido con una iniciativa hostil no la deja salir', () => {
  const fila = (codigo) => ({ area: 'IDC', codigo, titulo: PAGO_HOSTIL, estado: 'EN_CURSO', fecha: null });
  const { monitor } = derivarMonitor({ leidos: LEIDOS_VACIOS, ahoraMs: AHORA, tablero: [fila('[009]'), fila('[777]'), fila('')] });
  assert.equal(JSON.stringify(monitor).includes('451'), false);
  assert.equal(monitor.proyectos.find((p) => p.id === '009').titulo, 'Cerebro IDC');
  for (const p of monitor.proyectos.filter((x) => x.area === 'IDC' && !['002', '006', '007', '008', '009', '010'].includes(x.id))) assert.equal(p.titulo, null, p.id);
  assert.equal(validarMonitor(JSON.stringify(monitor)).ok, true);
});

test('esquema monitor: proyectos[].titulo de IDC solo el de la lista para su codigo, o null', () => {
  assert.equal(proyectoCon({ id: '009', campos: { titulo: PAGO_HOSTIL } }), false, 'texto en un codigo conocido');
  assert.equal(proyectoCon({ id: '009', campos: { titulo: 'BI' } }), false, 'el de otro codigo');
  assert.equal(proyectoCon({ id: '009', campos: { titulo: 'Cerebro IDC' } }), true);
  assert.equal(proyectoCon({ id: '009', campos: { titulo: null } }), true);
  assert.equal(proyectoCon({ id: 'i1', campos: { titulo: PAGO_HOSTIL } }), false, 'codigo desconocido con texto');
  assert.equal(proyectoCon({ id: 'i1', campos: { titulo: 'Cerebro IDC' } }), false, 'codigo desconocido con un titulo de la lista');
  assert.equal(proyectoCon({ id: 'i1', campos: { titulo: null } }), true);
  assert.equal(proyectoCon({ id: 'v1', campos: { titulo: PAGO_HOSTIL } }), false, 'INV solo con su etiqueta');
});

const NOMBRE_HOSTIL = 'Pagar contrato cliente X';
const CRON_HOSTIL = 'texto libre de la sesion';
const deProgramadas = (app, filas = []) => derivarProgramadas({ app, launchd: { filas, estados: null } }, AHORA);
const tarea = (displayName, cronExpression = '0 7 * * 1-5') => ({ displayName, cronExpression, enabled: true, lastRunAt: '2027-01-15T07:03:00-05:00' });
const programadaCon = (campos) => validarMonitor(monitorCon((m) => ({ ...m, eventos: [], programadas: [{ ...m.programadas[0], ...campos }] }))).ok;

test('armador: programadas[].nombre solo de la lista blanca (el resto sale «tarea n», n = posicion) y cron solo valido (el resto null)', () => {
  // la posicion es la de la lista ya ordenada por nombre real: [lista blanca, «Otra tarea», hostil]
  const [b, c, a] = deProgramadas([tarea(NOMBRE_HOSTIL, CRON_HOSTIL), tarea(NOMBRES_PROGRAMADAS[0]), tarea('Otra tarea', '*/5 * * * *')]);
  assert.deepEqual([b.nombre, b.cron], [NOMBRES_PROGRAMADAS[0], '0 7 * * 1-5']);
  assert.deepEqual([c.nombre, c.cron], ['tarea 2', '*/5 * * * *']);
  assert.deepEqual([a.nombre, a.cron], ['tarea 3', null]);
  const mas = deProgramadas([], [{ etiqueta: NOMBRE_HOSTIL, intervaloS: 2 * HORA_MS / SEGUNDO_MS, calendarios: [], deshabilitado: false }]);
  assert.deepEqual([mas[0].nombre, mas[0].cron], ['tarea 1', 'cada 2 h']);
  assert.equal(JSON.stringify([a, b, c, ...mas]).includes('Pagar'), false);
  assert.equal(JSON.stringify([a, b, c, ...mas]).includes('texto libre'), false);
});

test('esquema monitor: programadas[].nombre solo de la lista o «tarea n»; cron solo cron de 5 campos, «cada N …» o null', () => {
  for (const ok of [...NOMBRES_PROGRAMADAS, 'tarea 1', 'tarea 12']) assert.equal(programadaCon({ nombre: ok }), true, ok);
  for (const mal of [NOMBRE_HOSTIL, 'Tarea 1', 'tarea', 'tarea 0', 'tarea 1 x', 'tarea 1234', 'odin-sync-2', 'Odin-Sync']) assert.equal(programadaCon({ nombre: mal }), false, mal);
  for (const bien of NOMBRES_PROGRAMADAS) assert.equal(programadaCon({ nombre: bien }), true, bien);
  for (const ok of ['0 7 * * 1-5', '*/5 * * * *', '30 6 * * *', 'cada 2 h', 'cada 15 min', null]) assert.equal(programadaCon({ cron: ok }), true, String(ok));
  for (const mal of [CRON_HOSTIL, '0 7 * *', 'cada x h', 'cada 2 dias', '0 7 * * * extra', '']) assert.equal(programadaCon({ cron: mal }), false, mal);
});

// ---- listas fijas: tres nombres de programadas y patron de codigo e id de proyecto ----
const NOMBRES_FUERA = ['bajar-respaldos', 'prueba-restauracion', 'vigia-sitios'];

test('programadas: la lista blanca son exactamente tres nombres; bajar-respaldos, prueba-restauracion y vigia-sitios salen «tarea n»', () => {
  assert.deepEqual([...NOMBRES_PROGRAMADAS], ['Auditoría IDC (software + ODIN)', 'Parte diario de fábrica', 'odin-sync']);
  const r = deProgramadas([], NOMBRES_FUERA.map((etiqueta) => ({ etiqueta, intervaloS: 2 * HORA_MS / SEGUNDO_MS, calendarios: [], deshabilitado: false })));
  assert.deepEqual(r.map((p) => p.nombre), ['tarea 1', 'tarea 2', 'tarea 3']);
  assert.equal(JSON.stringify(r).includes('respaldo'), false);
  for (const fuera of NOMBRES_FUERA) assert.equal(programadaCon({ nombre: fuera }), false, fuera);
  assert.equal(programadaCon({ nombre: 'odin-sync' }), true);
});

const CODIGOS_HOSTILES = ['SECRETO', 'ClaveXYZ1234'];

test('armador: un codigo hostil en la iniciativa del TABLERO no sale en monitor.json (codigo vacio) y el id cumple su patron, en cualquier area', () => {
  const filas = [];
  for (const area of ['IDC', 'CGR', 'INV']) {
    for (const c of CODIGOS_HOSTILES) filas.push({ area, codigo: `[${c}]`, titulo: area === 'INV' ? 'Ahorro 1' : 'Iniciativa inventada', estado: 'EN_CURSO', fecha: null });
  }
  const { monitor } = derivarMonitor({ leidos: LEIDOS_VACIOS, ahoraMs: AHORA, tablero: filas });
  const texto = JSON.stringify(monitor);
  for (const c of CODIGOS_HOSTILES) assert.equal(texto.includes(c), false, c);
  for (const p of monitor.proyectos) {
    assert.match(p.codigo, /^(\[[0-9]{3}\])?$/, p.id);
    assert.match(p.id, /^([0-9]{3}|[icvx][0-9]{1,3})$/, p.id);
  }
  assert.equal(validarMonitor(texto).ok, true);
});

test('esquema monitor: proyectos[].codigo solo «[ddd]» o vacio, y proyectos[].id solo ddd o letra + 1 a 3 digitos; cada uno se rechaza por separado', () => {
  for (const mal of ['SECRETO', '[SECRETO]', 'ClaveXYZ1234', '[12]', '[1234]', ' ']) assert.equal(proyectoCon({ id: 'i1', campos: { codigo: mal } }), false, `codigo ${mal}`);
  for (const ok of ['', '[009]', '[777]']) assert.equal(proyectoCon({ id: 'i1', campos: { codigo: ok, titulo: null } }), true, `codigo ${ok}`);
  for (const mal of ['SECRETO', 'ClaveXYZ1234', 'i', 'i1234', 'q1', '12']) assert.equal(proyectoCon({ id: 'i1', campos: { id: mal } }), false, `id ${mal}`);
  for (const ok of ['i1', 'c12', 'v3', 'x999', '012']) assert.equal(proyectoCon({ id: 'i1', campos: { id: ok } }), true, `id ${ok}`);
});
