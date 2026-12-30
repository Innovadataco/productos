// Validador portable de `monitor.json` (esquema `monitor-6`) y del historial del monitor. Datos inventados.
import test from 'node:test';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { validarMonitor, validarHistorial, validarEventoHistorial, validarProgramada } from '../../sitio/esquema/validar-monitor.mjs';
import { MONITOR_VERSION, MONITOR_PROGRAMADAS_MAX, MONITOR_TOPE_TEXTO } from '../../sitio/esquema/monitor-esquema.mjs';
import { MARCA_DECIDE } from '../../sitio/esquema/marcas.mjs';
import { MARCA_DECIDE as REEXPORTADA } from '../../sitio/app/grafo-bandeja.mjs';

const MS = 5 * 100 * 100 * 100 * 100;
const FIXTURE = fs.readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');

const evento = (extra = {}) => ({ ms: MS, proyecto: '009', tipo: 'COMMIT', etapa: 'INTEGRA', rol: 'desarrollo_cerebro', titulo: 'cambio inventado', ...extra });

/** El fixture del contrato (inventado) con un cambio opcional por nivel. */
function monitor({ raiz = {}, proyecto = {}, evento: ev = {}, contadores = {} } = {}) {
  const base = JSON.parse(FIXTURE);
  base.contadores = { ...base.contadores, ...contadores };
  base.proyectos = base.proyectos.map((p) => (p.id === '009' ? { ...p, ...proyecto } : p));
  base.eventos = [{ ...base.eventos[0], ...ev }, ...base.eventos.slice(1)];
  return { ...base, ...raiz };
}
const validar = (m) => validarMonitor(JSON.stringify(m));
const codigo = (m) => validar(m).codigo;

test('el fixture del contrato (MONITOR-CONTRATO.md, inventado) pasa tal cual y la copia de prueba no se toca', () => {
  const r = validarMonitor(FIXTURE);
  assert.equal(r.ok, true, r.codigo);
  assert.equal(r.monitor.proyectos.length, 10);
  assert.equal(r.monitor.pulso.length, 48);
  assert.equal(r.monitor.proyectos.find((p) => p.id === '008').ahora.objetivo, null);
});

test('campo de mas o de menos: CAMPO, en la raiz, en un proyecto, en la etapa, en un evento y en una programada', () => {
  assert.equal(codigo(monitor({ raiz: { extra: 1 } })), 'CAMPO');
  assert.equal(codigo(monitor({ proyecto: { sha: 'x' } })), 'CAMPO');
  assert.equal(codigo(monitor({ proyecto: { etapa: { valor: null, origen: 'sin_dato', hace_min: null, x: 1 } } })), 'CAMPO');
  assert.equal(codigo(monitor({ evento: { sha: 'x' } })), 'CAMPO');
  const m = monitor();
  m.programadas = [{ ...m.programadas[0], id: 'x' }];
  assert.equal(codigo(m), 'CAMPO');
  const sinPulso = monitor();
  delete sinPulso.pulso;
  assert.equal(codigo(sinPulso), 'CAMPO');
});

test('esquema distinto (incluida la foto cerebro-2) da ESQUEMA', () => {
  for (const v of ['cerebro-2', 'monitor-1', 'monitor-2', 'monitor-3', 'monitor-4', 'monitor-5', '']) assert.equal(codigo(monitor({ raiz: { esquema: v } })), 'ESQUEMA', v);
  assert.equal(MONITOR_VERSION, 'monitor-6');
});

test('listas cerradas: etapa, estado, area, origen, tipo de evento y estado de programada fuera de la lista dan LISTA', () => {
  assert.equal(codigo(monitor({ proyecto: { etapa: { valor: 'OTRA', origen: 'inferido', hace_min: 3 } } })), 'LISTA');
  assert.equal(codigo(monitor({ proyecto: { estado: 'TRABAJANDO' } })), 'LISTA');
  assert.equal(codigo(monitor({ proyecto: { area: 'XYZ' } })), 'LISTA');
  assert.equal(codigo(monitor({ proyecto: { etapa: { valor: 'PLAN', origen: 'real', hace_min: 3 } } })), 'LISTA');
  assert.equal(codigo(monitor({ evento: { tipo: 'SESION' } })), 'LISTA');
  assert.equal(codigo(monitor({ raiz: { ceo_idc: { ...JSON.parse(FIXTURE).ceo_idc, estado: 'DORMIDO' } } })), 'LISTA');
  const m = monitor();
  m.programadas = [{ ...m.programadas[0], estado: 'RARO' }];
  assert.equal(codigo(m), 'LISTA');
});

test('[008]: su objetivo es siempre null (CONDICION); rol y herramienta si caben, como en el fixture', () => {
  const con = (ahora) => {
    const m = monitor();
    m.proyectos = m.proyectos.map((p) => (p.id === '008' ? { ...p, ahora } : p));
    return m;
  };
  assert.equal(codigo(con({ rol: 'Desarrollo Inv', herramienta: 'Edit', objetivo: 'algo', origen: 'dato' })), 'CONDICION');
  assert.equal(validar(con({ rol: 'Desarrollo Inv', herramienta: 'Edit', objetivo: null, origen: 'dato' })).ok, true);
  assert.equal(validar(con(null)).ok, true);
});

test('un titulo de evento u objetivo que nombra 008 es CONDICION; 1008 o 0089 no son 008', () => {
  assert.equal(codigo(monitor({ evento: { titulo: 'Revisar inv-008 hoy' } })), 'CONDICION');
  assert.equal(codigo(monitor({ proyecto: { ahora: { rol: 'Desarrollo Cerebro', herramienta: 'gh', objetivo: 'PR 008', origen: 'dato' } } })), 'CONDICION');
  assert.equal(codigo(monitor({ proyecto: { titulo: 'Item 1008 y 0089' } })), 'CONDICION', 'el titulo de IDC es solo el de la lista fija de su codigo: ningun otro texto, ni limpio');
  assert.equal(codigo(monitor({ evento: { titulo: 'Item 1008 y 0089' } })), 'CONDICION', 'un evento MENSAJE ya no lleva titulo, ni uno limpio');
});

test('M1: el validador rechaza sha, ruta y palabras de Inversiones en titulos y objetivos (CONDICION); el 008 y las filas INV quedan exentas de las palabras', () => {
  const malos = ['fix (a1b2c3d4e5f6) listo', 'abre /Users/inventado/x', 'mira ~/otra/ruta', 'en /private/tmp/y', 'Cierre de Fábrica Inversiones', 'Algo de Inv', 'Tema INV', 'Inversión nueva'];
  for (const t of malos) {
    assert.equal(codigo(monitor({ evento: { titulo: t } })), 'CONDICION', t);
    assert.equal(codigo(monitor({ proyecto: { titulo: t } })), 'CONDICION', t);
    assert.equal(codigo(monitor({ proyecto: { ahora: { rol: 'Desarrollo Cerebro', herramienta: 'h', objetivo: t, origen: 'dato' } } })), 'CONDICION', t);
  }
  assert.equal(codigo(monitor({ proyecto: { titulo: 'Item abcdef y 1234567 y invitado' } })), 'CONDICION', 'tampoco un texto limpio: no es el titulo de la lista');
  const inv = monitor();
  inv.proyectos = inv.proyectos.map((p) => (p.area === 'INV' || p.id === '008' ? { ...p, titulo: 'Inversiones' } : p));
  assert.equal(validar(inv).ok, true);
  const conRuta = monitor();
  conRuta.proyectos = conRuta.proyectos.map((p) => (p.id === '008' ? { ...p, titulo: '/Users/x/y' } : p));
  assert.equal(codigo(conRuta), 'CONDICION');
});

test('SESION_MSG lleva titulo null: con titulo es CONDICION', () => {
  assert.equal(codigo(monitor({ evento: { tipo: 'SESION_MSG', titulo: 'texto', de: 'Líder de Fábrica', para: 'Fábrica Cerebro' } })), 'CONDICION');
  assert.equal(validar(monitor({ evento: { tipo: 'SESION_MSG', titulo: null, de: 'Líder de Fábrica', para: 'Fábrica Cerebro' } })).ok, true);
});

test('topes de largo: titulo de 300 pasa, de 301 da RANGO (evento, proyecto, objetivo); herramienta de 81 da RANGO', () => {
  assert.equal(codigo(monitor({ proyecto: { titulo: 'x'.repeat(MONITOR_TOPE_TEXTO) } })), 'CONDICION', 'el titulo de IDC ya no es libre: el tope de la forma sigue por encima');
  assert.equal(codigo(monitor({ evento: { titulo: 'x'.repeat(MONITOR_TOPE_TEXTO) } })), 'CONDICION', 'el evento ya no lleva titulo: el tope de la forma sigue por encima');
  assert.equal(codigo(monitor({ evento: { titulo: 'x'.repeat(301) } })), 'RANGO');
  assert.equal(codigo(monitor({ proyecto: { titulo: 'x'.repeat(301) } })), 'RANGO');
  assert.equal(codigo(monitor({ proyecto: { ahora: { rol: 'Desarrollo Cerebro', herramienta: 'h', objetivo: 'x'.repeat(301), origen: 'dato' } } })), 'RANGO');
  assert.equal(codigo(monitor({ proyecto: { ahora: { rol: 'Desarrollo Cerebro', herramienta: 'x'.repeat(81), objetivo: null, origen: 'dato' } } })), 'RANGO');
});

test('etapa y origen van juntos: valor null con dato, PLAN con dato, INTEGRA inferido o DESPLIEGUE fuera de 009 dan CONDICION', () => {
  assert.equal(codigo(monitor({ proyecto: { etapa: { valor: null, origen: 'dato', hace_min: null } } })), 'CONDICION');
  assert.equal(codigo(monitor({ proyecto: { etapa: { valor: 'PLAN', origen: 'dato', hace_min: 3 } } })), 'CONDICION');
  assert.equal(codigo(monitor({ proyecto: { etapa: { valor: 'INTEGRA', origen: 'inferido', hace_min: 3 } } })), 'CONDICION');
  const fuera = monitor();
  fuera.proyectos = fuera.proyectos.map((p) => (p.id === '002' ? { ...p, etapa: { valor: 'DESPLIEGUE', origen: 'dato', hace_min: 3 } } : p));
  assert.equal(codigo(fuera), 'CONDICION');
  assert.equal(validar(monitor({ proyecto: { etapa: { valor: 'DESPLIEGUE', origen: 'dato', hace_min: 3 } } })).ok, true);
});

test('un objetivo exige herramienta (CONDICION); ids repetidos, evento de un proyecto que no esta y eventos repetidos tambien', () => {
  assert.equal(codigo(monitor({ proyecto: { ahora: { rol: 'Desarrollo Cerebro', herramienta: null, objetivo: 'x', origen: 'dato' } } })), 'CONDICION');
  const repetido = monitor();
  repetido.proyectos = [...repetido.proyectos, { ...repetido.proyectos[0] }];
  assert.equal(codigo(repetido), 'CONDICION');
  assert.equal(codigo(monitor({ evento: { proyecto: 'zzz' } })), 'LISTA', 'monitor-6: el proyecto del evento es de la lista cerrada');
  assert.equal(codigo(monitor({ evento: { proyecto: '010' } })), 'CONDICION', 'un id de la lista pero sin fila en proyectos[] sigue siendo CONDICION');
  const ids = monitor();
  ids.eventos = [ids.eventos[0], { ...ids.eventos[0] }];
  assert.equal(codigo(ids), 'CONDICION');
});

test('numeros: decimales (TIPO), negativos (RANGO), hace_min mas de 24 h (RANGO)', () => {
  assert.equal(validarMonitor(FIXTURE.replace('"trabajando": 2', '"trabajando": 1.5')).codigo, 'TIPO');
  assert.equal(validarMonitor(FIXTURE.replace('"trabajando": 2', '"trabajando": -1')).codigo, 'RANGO');
  assert.equal(validar(monitor({ evento: { hace_min: 24 * 60 } })).ok, true);
  assert.equal(codigo(monitor({ evento: { hace_min: 24 * 60 + 1 } })), 'RANGO');
});

test('pulso: exactamente 48 enteros; 47 o 49 dan RANGO, uno negativo o decimal tambien', () => {
  const con = (pulso) => codigo(monitor({ raiz: { pulso } }));
  assert.equal(con(Array(47).fill(0)), 'RANGO');
  assert.equal(con(Array(49).fill(0)), 'RANGO');
  assert.equal(validar(monitor({ raiz: { pulso: Array(48).fill(0) } })).ok, true);
  assert.equal(validarMonitor(FIXTURE.replace(/"pulso": \[\s*0,/, '"pulso": [\n  0.5,')).codigo, 'TIPO');
});

test('cantidad de eventos (300) y de proyectos (100): el tope pasa, uno mas da RANGO', () => {
  const ev = (n) => Array.from({ length: n }, (_, i) => ({ ...JSON.parse(FIXTURE).eventos[0], id: `e${String(i).padStart(3, '0')}` }));
  assert.equal(validar(monitor({ raiz: { eventos: ev(300) } })).ok, true);
  assert.equal(codigo(monitor({ raiz: { eventos: ev(301) } })), 'RANGO');
  // filas de otra area (no de desarrollo): sin dueno, fase ni siguiente (monitor-6) y con la etapa sin dato
  const pr = (n) => Array.from({ length: n }, (_, i) => ({ ...JSON.parse(FIXTURE).proyectos[0], id: `x${i}`, dueno: null, fase: null, siguiente: null }));
  const sinEventos = { eventos: [] };
  assert.equal(validar(monitor({ raiz: { ...sinEventos, proyectos: pr(100) } })).ok, true);
  assert.equal(codigo(monitor({ raiz: { ...sinEventos, proyectos: pr(101) } })), 'RANGO');
});

test('generado y fechas: ISO con zona (Z o -05:00, con o sin segundos) y AAAA-MM-DD; otro formato da FORMATO', () => {
  for (const ok of ['2027-01-15T10:00-05:00', '2027-01-15T10:00:30Z', '2027-01-15T10:00:30+00:00']) assert.equal(validar(monitor({ raiz: { generado: ok, tokens: null } })).ok, true, ok); // sin tokens: su día de Bogotá debe cuadrar con `generado`
  for (const mal of ['2027-01-15', '2027-01-15T10:00', '2027-13-15T10:00Z', '2027-01-15T25:00Z', 'ayer']) assert.equal(codigo(monitor({ raiz: { generado: mal, tokens: null } })), 'FORMATO', mal);
  assert.equal(codigo(monitor({ proyecto: { fecha: '15-01-2027' } })), 'FORMATO');
  assert.equal(codigo(monitor({ proyecto: { fecha: '2027-02-45' } })), 'FORMATO');
  assert.equal(validar(monitor({ proyecto: { fecha: null } })).ok, true);
});

test('mas de 256 KiB es TAMANO, aunque el JSON sea valido', () => {
  assert.equal(validarMonitor(`${FIXTURE}${' '.repeat(256 * 1024)}`).codigo, 'TAMANO');
});

test('entrada ilegible: JSON, clave duplicada y no texto; nunca lanza', () => {
  assert.equal(validarMonitor('{').codigo, 'JSON');
  assert.equal(validarMonitor('{"a":1,"a":2}').codigo, 'DUPLICADA');
  for (const malo of [null, undefined, 7, {}, []]) assert.equal(validarMonitor(malo).ok, false, String(malo));
  assert.equal(validarMonitor('[]').ok, false);
});

test('evento del historial: el mismo evento del monitor; campo de mas, rol de Inversiones y 008 se rechazan', () => {
  assert.equal(validarEventoHistorial(evento()).ok, true);
  assert.equal(validarEventoHistorial({ ...evento(), sha: 'abc' }).codigo, 'CAMPO');
  assert.equal(validarEventoHistorial(evento({ rol: 'fabrica_inv' })).codigo, 'LISTA');
  assert.equal(validarEventoHistorial(evento({ proyecto: '008' })).codigo, 'LISTA');
  assert.equal(validarEventoHistorial(evento({ titulo: 'sobre 008' })).codigo, 'CONDICION');
  const sinTitulo = evento();
  delete sinTitulo.titulo;
  assert.equal(validarEventoHistorial(sinTitulo).codigo, 'CAMPO');
  assert.equal(validarEventoHistorial(1n).ok, false);
  assert.equal(validarEventoHistorial(undefined).ok, false);
});

test('archivo de un dia: version 1 con hasta 2000 eventos y 512 KiB', () => {
  const dia = (eventos, version = 1) => JSON.stringify({ version, eventos });
  assert.equal(validarHistorial(dia([evento()])).ok, true);
  assert.equal(validarHistorial(dia([evento()], 2)).codigo, 'ESQUEMA');
  assert.equal(validarHistorial(dia(Array.from({ length: 2000 }, () => evento()))).ok, true);
  assert.equal(validarHistorial(dia(Array.from({ length: 2001 }, () => evento()))).codigo, 'RANGO');
  assert.equal(validarHistorial(dia([evento({ titulo: 'x'.repeat(301) })])).codigo, 'RANGO');
  assert.equal(validarHistorial(`${dia([])}${' '.repeat(512 * 1024)}`).codigo, 'TAMANO');
  assert.equal(validarHistorial('no es json').codigo, 'JSON');
});

/** Un campo de contadores que el contrato no conoce (como el nombre que tenia en un contrato anterior): da CAMPO. */
const CAMPO_AJENO = 'decide_otro';

test('contadores.decide_direccion: entero >= 0 o null (sin dato); un campo ajeno y los valores raros se rechazan', () => {
  assert.equal(JSON.parse(FIXTURE).contadores.decide_direccion, 1);
  for (const v of [0, 1, 7]) assert.equal(validar(monitor({ contadores: { decide_direccion: v } })).ok, true, String(v));
  const nulo = validar(monitor({ contadores: { decide_direccion: null } }));
  assert.equal(nulo.ok, true, nulo.codigo);
  assert.equal(nulo.monitor.contadores.decide_direccion, null);
  for (const v of [-1, 2 ** 21]) assert.equal(codigo(monitor({ contadores: { decide_direccion: v } })), 'RANGO', String(v));
  for (const v of ['1', 1.5, true, [], {}]) assert.equal(codigo(monitor({ contadores: { decide_direccion: v } })), 'TIPO', JSON.stringify(v));
  const sinCampo = monitor();
  delete sinCampo.contadores.decide_direccion;
  assert.equal(codigo(sinCampo), 'CAMPO');
});

test('un campo de contadores ajeno al contrato da CAMPO (solo o junto al nuevo) y los demas contadores siguen sin admitir null', () => {
  const viejo = monitor();
  viejo.contadores = { ...viejo.contadores, [CAMPO_AJENO]: viejo.contadores.decide_direccion };
  delete viejo.contadores.decide_direccion;
  assert.equal(codigo(viejo), 'CAMPO');
  const ambos = monitor({ contadores: { [CAMPO_AJENO]: 1 } });
  assert.equal(codigo(ambos), 'CAMPO');
  for (const c of ['trabajando', 'en_revision', 'agentes']) assert.equal(codigo(monitor({ contadores: { [c]: null } })), 'TIPO', c);
});

test('programadas: arreglo o null (sin dato); un objeto o un texto da TIPO y [] sigue siendo valido', () => {
  const nula = validar(monitor({ raiz: { programadas: null } }));
  assert.equal(nula.ok, true, nula.codigo);
  assert.equal(nula.monitor.programadas, null);
  const vacia = validar(monitor({ raiz: { programadas: [] } }));
  assert.deepEqual([vacia.ok, [...vacia.monitor.programadas]], [true, []]);
  for (const v of [{}, 'x', 0, true]) assert.equal(codigo(monitor({ raiz: { programadas: v } })), 'TIPO', JSON.stringify(v));
  const sin = monitor();
  delete sin.programadas;
  assert.equal(codigo(sin), 'CAMPO');
  const demas = monitor({ raiz: { programadas: Array.from({ length: MONITOR_PROGRAMADAS_MAX + 1 }, () => JSON.parse(FIXTURE).programadas[0]) } });
  assert.equal(codigo(demas), 'RANGO');
});

test('las dos variantes sin dato juntas (decide null y programadas null) validan y no cambian nada mas', () => {
  const m = monitor({ contadores: { decide_direccion: null }, raiz: { programadas: null } });
  const r = validar(m);
  assert.equal(r.ok, true, r.codigo);
  assert.deepEqual([r.monitor.contadores.decide_direccion, r.monitor.programadas, r.monitor.proyectos.length], [null, null, 10]);
});

test('MARCA_DECIDE (solo la consola cerebro-2; el recolector usa --marca-decide): una sola copia en sitio/esquema, reexportada por el grafo, con el comportamiento de siempre', () => {
  assert.equal(REEXPORTADA, MARCA_DECIDE);
  for (const si of ['x · DECIDE JUNTA', 'x ·DECIDE CEO', 'x · \u00a0DECIDE\u2003JUNTA', 'x ·\tDECIDE\nÁLVARO']) assert.ok(MARCA_DECIDE.test(si), JSON.stringify(si));
  for (const no of ['DECIDE JUNTA', 'x · decide JUNTA', 'x · DECIDE junta', 'x · DECIDE ', 'x · DECIDE Junta']) assert.equal(MARCA_DECIDE.test(no), false, JSON.stringify(no));
});

test('MARCA_DECIDE: el espacio es el mismo conjunto que la clase abreviada para todos los puntos de codigo', () => {
  const original = /·\s*DECIDE\s+\p{Lu}+(?!\p{L})/u;
  const ultimo = 0x10ffff;
  const distintos = [];
  for (let cp = 0; cp <= ultimo; cp += 1) {
    if (cp >= 0xd800 && cp <= 0xdfff) continue;
    const texto = `·${String.fromCodePoint(cp)}DECIDE${String.fromCodePoint(cp)}A`;
    if (original.test(texto) !== MARCA_DECIDE.test(texto)) distintos.push(cp);
  }
  assert.deepEqual(distintos, []);
});

test('INV: el validador acepta las etiquetas de la lista cerrada y rechaza un titulo INV fuera del patron; la fila 008 sigue exenta', () => {
  const conInv = (titulo, codigo = '') => {
    const m = monitor();
    m.proyectos = m.proyectos.map((p) => (p.id === '009' ? { ...p, area: 'INV', titulo, codigo, fecha: null, hito: null } : p));
    return m;
  };
  for (const t of ['Ahorro', 'Acciones 2', 'Crédito', 'Inmueble 10', 'Impuestos', 'Inversiones', 'Inversiones 3', 'Inmueble 99']) assert.equal(validar(conInv(t)).ok, true, t);
  for (const t of ['Ahorro de ejemplo', 'Zzcentinela', 'Inmueble 0x', 'inmueble', 'Inversiones  1', '', 'Inversiones 99999999', 'Inmueble 100']) assert.equal(codigo(conInv(t)), 'CONDICION', t);
  assert.equal(validar(monitor({ proyecto: { ahora: { rol: 'Desarrollo Cerebro', herramienta: 'Browser', objetivo: null, origen: 'dato' } } })).ok, true);
  assert.equal(codigo(monitor({ proyecto: { ahora: { rol: 'Desarrollo Cerebro', herramienta: 'mcp__x__op', objetivo: null, origen: 'dato' } } })), 'CONDICION');
});

test('INV: el codigo de una fila INV es siempre vacio; herramienta con 008/inv o familia fuera de lista es CONDICION', () => {
  const conCodigo = (c) => { const m = monitor(); m.proyectos = m.proyectos.map((p) => (p.id === '009' ? { ...p, area: 'INV', titulo: 'Inmueble', codigo: c, fecha: null, hito: null } : p)); return codigo(m); };
  assert.equal(conCodigo('[009]'), 'CONDICION', 'un codigo valido en una fila INV sigue rechazado');
  for (const c of ['[SECRETO1]', 'x']) assert.equal(conCodigo(c), 'FORMATO', `${c}: el patron del codigo rechaza antes`);
  const ahora = (herramienta) => monitor({ proyecto: { ahora: { rol: 'Desarrollo Cerebro', herramienta, objetivo: null, origen: 'dato' } } });
  for (const h of ['inv-008', 'Inversiones', 'x 008', 'INV']) assert.equal(codigo(ahora(h)), 'CONDICION', h);
  for (const h of ['Browser', 'MCP', 'claude-artifacts', 'git commit']) assert.equal(validar(ahora(h)).ok, true, h);
});

test('PROGRAMADA: el nombre y el cron pasan por el filtro de texto (008/inv/inversiones, ruta, commit) en monitor.json', () => {
  const con = (extra) => {
    const m = monitor();
    m.programadas = [{ ...m.programadas[0], ...extra }, ...m.programadas.slice(1)];
    return m;
  };
  assert.equal(validar(con({})).ok, true);
  for (const nombre of ['Respaldo inv', 'Respaldo 008', 'Cierre de Inversiones', '/Users/x/y', 'revisa ~/otra/ruta', 'tarea a1b2c3d4e5f6']) assert.equal(codigo(con({ nombre })), 'CONDICION', nombre);
  for (const cron of ['/Users/x/y', '/private/tmp/z']) assert.equal(codigo(con({ cron })), 'CONDICION', cron);
  assert.equal(codigo(con({ nombre: 'Parte de fábrica abcdef y 1234567' })), 'CONDICION', 'un nombre fuera de la lista blanca no sale, ni limpio');
});

test('validarProgramada: acepta una fila del fixture y rechaza campo de mas, lista, formato y filtro de texto', () => {
  const fila = JSON.parse(FIXTURE).programadas[0];
  const r = validarProgramada(fila);
  assert.equal(r.ok, true);
  assert.deepEqual(r.programada, fila);
  assert.equal(Object.isFrozen(r.programada), true);
  for (const f of JSON.parse(FIXTURE).programadas) assert.equal(validarProgramada(f).ok, true, f.nombre);
  assert.equal(validarProgramada({ ...fila, id: 'x' }).codigo, 'CAMPO');
  assert.equal(validarProgramada({ ...fila, estado: 'RARO' }).codigo, 'LISTA');
  assert.equal(validarProgramada({ ...fila, proxima: 'manana' }).codigo, 'FORMATO');
  assert.equal(validarProgramada({ ...fila, nombre: 'Respaldo inv' }).codigo, 'CONDICION');
  assert.equal(validarProgramada({ ...fila, nombre: '/Users/x/y' }).codigo, 'CONDICION');
  assert.equal(validarProgramada({ ...fila, cron: '/home/x/y' }).codigo, 'CONDICION');
  assert.equal(validarProgramada({ ...fila, nombre: 'tarea a1b2c3d4e5f6' }).codigo, 'CONDICION');
  for (const malo of [null, undefined, 1n, 'x', []]) assert.equal(validarProgramada(malo).ok, false, String(malo));
});

// ---- el campo `tokens` (MONITOR-CONTRATO.md) ----
const tokens = (cambio = (t) => t) => { const m = JSON.parse(FIXTURE); m.tokens = cambio(m.tokens); return m; };
const COMPLETO = () => JSON.parse(FIXTURE).tokens;

test('validador monitor-5: acepta tokens completos, «calculando» y null; rechaza monitor-2 y las cifras que no cuadran', () => {
  assert.equal(validar(tokens()).ok, true, 'el fixture del contrato');
  assert.equal(validar(tokens(() => ({ fuente: 'claude-code-mac', calculando: true }))).ok, true, 'solo calculando');
  assert.equal(validar(tokens(() => null)).ok, true, 'sin dato');
  // monitor-2 (sin tokens y con su esquema) y un monitor-4 sin el campo no pasan
  assert.equal(codigo(monitor({ raiz: { esquema: 'monitor-2' } })), 'ESQUEMA');
  const sinCampo = JSON.parse(FIXTURE); delete sinCampo.tokens;
  assert.equal(codigo(sinCampo), 'CAMPO');
  // calculando junto con cifras, o sin fuente fija, o con otra fuente
  assert.equal(codigo(tokens((t) => ({ ...t, calculando: true }))), 'CAMPO');
  assert.equal(codigo(tokens(() => ({ calculando: true }))), 'CAMPO');
  assert.equal(codigo(tokens(() => ({ fuente: 'claude-code-mac', calculando: false }))), 'TIPO');
  assert.equal(codigo(tokens((t) => ({ ...t, fuente: 'otra' }))), 'LISTA');
  // total = suma de horas = suma de clases; total del mes = suma de días; hoy = su día del mes
  assert.equal(codigo(tokens((t) => ({ ...t, hoy: { ...t.hoy, total: t.hoy.total + 1 } }))), 'CONDICION');
  assert.equal(codigo(tokens((t) => ({ ...t, hoy: { ...t.hoy, clases: { ...t.hoy.clases, salida: 0 } } }))), 'CONDICION');
  assert.equal(codigo(tokens((t) => ({ ...t, mes: { ...t.mes, total: t.mes.total + 1 } }))), 'CONDICION');
  assert.equal(codigo(tokens((t) => ({ ...t, mes: { ...t.mes, por_dia: t.mes.por_dia.map((v, i) => (i === 16 ? v + 1 : v)), total: t.mes.total + 1 } }))), 'CONDICION');
  // día de Bogotá de `generado`, horas y días por venir en 0, largos exactos
  assert.equal(codigo(tokens((t) => ({ ...t, hoy: { ...t.hoy, fecha: '2026-12-16' } }))), 'CONDICION');
  assert.equal(codigo(tokens((t) => ({ ...t, mes: { ...t.mes, mes: '2026-11' } }))), 'CONDICION');
  assert.equal(codigo(tokens((t) => ({ ...t, hoy: { ...t.hoy, por_hora: t.hoy.por_hora.slice(1) } }))), 'RANGO');
  assert.equal(codigo(tokens((t) => ({ ...t, mes: { ...t.mes, por_dia: t.mes.por_dia.slice(1) } }))), 'CONDICION');
  assert.equal(codigo(tokens((t) => ({ ...t, ultimo_dato: 'ayer' }))), 'FORMATO');
  assert.equal(codigo(tokens((t) => ({ ...t, ahora_por_minuto: -1 }))), 'RANGO');
  assert.equal(codigo(tokens((t) => ({ ...t, ahora_por_minuto: 1.5 }))), 'TIPO');
  // privacidad de la forma: ningún campo de más (sesión, ruta, proyecto, modelo)
  for (const extra of ['sesion', 'proyecto', 'modelo', 'ruta', 'id']) assert.equal(codigo(tokens((t) => ({ ...t, [extra]: 'x' }))), 'CAMPO', extra);
  assert.equal(codigo(tokens((t) => ({ ...t, hoy: { ...t.hoy, modelo: 'x' } }))), 'CAMPO');
  assert.deepEqual(Object.keys(COMPLETO()).sort(), ['ahora_por_minuto', 'fuente', 'hoy', 'mes', 'por_rol', 'sin_leer', 'ultimo_dato', 'ultimos_60_min']);
});

test('validador monitor-4 · sin_leer: entero ≥ 0, obligatorio con cifras y ausente en «calculando»', () => {
  assert.equal(JSON.parse(FIXTURE).tokens.sin_leer, 0, 'el fixture del contrato lo trae');
  assert.equal(validar(tokens((t) => ({ ...t, sin_leer: 3 }))).ok, true, 'con archivos sin leer sigue siendo válido');
  const sinCampo = tokens((t) => { const { sin_leer: _quitado, ...resto } = t; return resto; });
  assert.equal(codigo(sinCampo), 'CAMPO', 'con cifras es obligatorio');
  for (const malo of [-1, 1.5, '2', null, 2 ** 53, 1000 * 1000 * 1000]) assert.equal(validar(tokens((t) => ({ ...t, sin_leer: malo }))).ok, false, String(malo));
  assert.equal(codigo(tokens(() => ({ fuente: 'claude-code-mac', calculando: true, sin_leer: 0 }))), 'CAMPO', 'en «calculando» no va');
});
