// Cierres del validador de `monitor-6` (decididos por Fabrica Cerebro para este PR):
// (1) `eventos[].proyecto` deja de ser texto libre y pasa a la lista cerrada de los PROYECTOS del monitor (008 y 010 incluidos) o null; un evento de [008] nunca lleva titulo;
//     el evento del HISTORIAL sigue con `proyecto_publico` (sin 008);
// (2) el validador impone el ALCANCE de la etapa: 002, 006 y 007 SIEMPRE traen etapa SIN_DATO; 008, 009 y 010 siguen su regla de siempre.
// Todo parte del fixture inventado del contrato, cambiado en memoria. Datos inventados.
import test from 'node:test';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { validarMonitor, validarEventoHistorial } from '../../sitio/esquema/validar-monitor.mjs';
import { LISTAS_MONITOR, TITULO_DESPLIEGUE } from '../../sitio/esquema/monitor-esquema.mjs';

const FIXTURE = fs.readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
const base = () => JSON.parse(FIXTURE);
const validar = (m) => validarMonitor(JSON.stringify(m));
const codigo = (cambio) => {
  const m = base();
  cambio(m);
  const r = validar(m);
  return r.ok ? 'OK' : r.codigo;
};
const enProyecto = (id, cambio) => (m) => { m.proyectos = m.proyectos.map((p) => (p.id === id ? { ...p, ...cambio(p) } : p)); };
const conEvento = (proyecto) => (m) => { m.eventos = m.eventos.map((e, i) => (i === 0 ? { ...e, proyecto } : e)); };
const FILA_010 = (m) => ({
  ...m.proyectos.find((p) => p.id === '009'), id: '010', codigo: '[010]', titulo: 'Vigía Social', dueno: 'Fábrica Vigía', fase: null, siguiente: null,
  etapa: { valor: null, origen: 'sin_dato', hace_min: null }, version: null, agentes: 0, ahora: null,
});
const ETAPA = (valor, origen, hace) => ({ valor, origen, hace_min: hace });
const HACE_ALGO = 17;

// ---- (1) eventos[].proyecto: lista cerrada PROPIA del monitor = los proyectos del monitor (008 y 010 incluidos) o null ----
const TITULO_DE_008 = 'Titulo inventado que no debe salir';
const conEvento008 = (titulo) => (m) => { m.eventos = m.eventos.map((e, i) => (i === 0 ? { ...e, proyecto: '008', tipo: 'COMMIT', titulo } : e)); };

test('eventos[].proyecto: el fixture pasa; cada proyecto del monitor (008 y 010 incluidos) con fila pasa, sin titulo', () => {
  assert.equal(validar(base()).ok, true);
  const proyectos = [...LISTAS_MONITOR.proyecto];
  assert.deepEqual(proyectos, ['002', '006', '007', '008', '009', '010']);
  for (const id of proyectos) {
    const m = base();
    if (id === '010') m.proyectos = [...m.proyectos, FILA_010(m)];
    m.eventos = m.eventos.map((e, i) => (i === 0 ? { ...e, proyecto: id, tipo: 'COMMIT', titulo: null } : e));
    assert.equal(validar(m).ok, true, id);
  }
});

test('eventos[].proyecto: un proyecto fuera de la lista del monitor es LISTA (011, zzz, ids de otras filas, texto libre, nombres, rutas, HTML, vacio)', () => {
  const malos = ['011', 'zzz', 'i2', 'c5', 'v1', 'x1', '999', '9', '0099', '[009]', 'Cerebro', 'Fulano', '/Users/x/y', '<b>009</b>', '009 ', '', 'ABCDEFGHIJKL'];
  for (const p of malos) assert.equal(codigo(conEvento(p)), 'LISTA', JSON.stringify(p));
});

test('eventos[].proyecto: un valor que no es texto ni null es TIPO; un proyecto de la lista que no es una fila sigue siendo CONDICION', () => {
  for (const p of [9, true, ['009'], { id: '009' }]) assert.equal(codigo(conEvento(p)), 'TIPO', JSON.stringify(p));
  assert.equal(codigo((m) => { m.proyectos = m.proyectos.filter((p) => p.id !== '006'); conEvento('006')(m); }), 'CONDICION');
});

test('evento de [008]: sin titulo pasa; con CUALQUIER titulo es CONDICION (aunque sea la plantilla de despliegue o el de un commit)', () => {
  assert.equal(codigo(conEvento008(null)), 'OK');
  assert.equal(codigo(conEvento008(TITULO_DE_008)), 'CONDICION');
  assert.equal(codigo(conEvento008('')), 'CONDICION', 'ni el texto vacio');
  assert.equal(codigo((m) => { m.eventos = m.eventos.map((e, i) => (i === 0 ? { ...e, proyecto: '008', tipo: 'DESPLIEGUE', titulo: TITULO_DESPLIEGUE } : e)); }), 'CONDICION', 'ni la plantilla de despliegue');
  assert.equal(codigo((m) => { m.eventos = m.eventos.map((e, i) => (i === 0 ? { ...e, proyecto: '009', tipo: 'DESPLIEGUE', titulo: TITULO_DESPLIEGUE } : e)); }), 'OK', 'control: la plantilla en otro proyecto si pasa');
});

test('el HISTORIAL sigue SIN 008: un evento de historial con 008 es LISTA; la lista publica no se amplia', () => {
  const evento = { ms: 1_800_000_000_000, proyecto: '008', tipo: 'COMMIT', etapa: 'INTEGRA', rol: null, titulo: null };
  assert.deepEqual(validarEventoHistorial(evento), { ok: false, codigo: 'LISTA' });
  assert.equal(validarEventoHistorial({ ...evento, proyecto: '009' }).ok, true);
  assert.deepEqual([...LISTAS_MONITOR.proyecto_publico], ['002', '006', '007', '009', '010'], 'proyecto_publico queda como estaba');
});

// ---- (2) alcance de la etapa ----
test('alcance: 002, 006 y 007 con etapa SIN_DATO (valor null, origen sin_dato, hace_min null) pasan', () => {
  for (const id of ['002', '006', '007']) assert.equal(codigo(enProyecto(id, () => ({ etapa: ETAPA(null, 'sin_dato', null) }))), 'OK', id);
});

test('alcance: 002, 006 y 007 con cualquier etapa con valor son CONDICION, sea dato, inferida o con otro origen (002 en INTEGRA es el caso del contrato)', () => {
  for (const id of ['002', '006', '007']) {
    for (const valor of ['PLAN', 'CONSTRUYE', 'REVISION']) assert.equal(codigo(enProyecto(id, () => ({ etapa: ETAPA(valor, 'inferido', HACE_ALGO) }))), 'CONDICION', `${id} ${valor}`);
    for (const valor of ['INTEGRA', 'DESPLIEGUE']) assert.equal(codigo(enProyecto(id, () => ({ etapa: ETAPA(valor, 'dato', HACE_ALGO) }))), 'CONDICION', `${id} ${valor}`);
  }
  assert.equal(codigo(enProyecto('002', () => ({ etapa: ETAPA('INTEGRA', 'dato', 0) }))), 'CONDICION', 'hace_min 0');
});

test('alcance: 002, 006 y 007 con la etapa a medias (origen sin_dato con valor, valor null con hace_min u origen dato) siguen rechazadas', () => {
  for (const id of ['002', '006', '007']) {
    for (const etapa of [ETAPA('INTEGRA', 'sin_dato', null), ETAPA(null, 'dato', null), ETAPA(null, 'sin_dato', HACE_ALGO), ETAPA(null, 'inferido', null)]) {
      assert.equal(codigo(enProyecto(id, () => ({ etapa }))), 'CONDICION', `${id} ${JSON.stringify(etapa)}`);
    }
  }
});

test('alcance: 008 y 009 siguen con su regla actual (INTEGRA, CONSTRUYE y DESPLIEGUE con su origen pasan; origen cruzado, no)', () => {
  for (const id of ['008', '009']) {
    assert.equal(codigo(enProyecto(id, () => ({ etapa: ETAPA('INTEGRA', 'dato', HACE_ALGO) }))), 'OK', `${id} INTEGRA`);
    assert.equal(codigo(enProyecto(id, () => ({ etapa: ETAPA('DESPLIEGUE', 'dato', HACE_ALGO) }))), 'OK', `${id} DESPLIEGUE`);
    assert.equal(codigo(enProyecto(id, () => ({ etapa: ETAPA('CONSTRUYE', 'inferido', HACE_ALGO) }))), 'OK', `${id} CONSTRUYE`);
    assert.equal(codigo(enProyecto(id, () => ({ etapa: ETAPA('INTEGRA', 'inferido', HACE_ALGO) }))), 'CONDICION', `${id} origen cruzado`);
    assert.equal(codigo(enProyecto(id, () => ({ etapa: ETAPA(null, 'sin_dato', null) }))), 'OK', `${id} sin dato`);
  }
});

test('alcance: 010 sigue su regla actual (SIN_DATO e INTEGRA pasan; DESPLIEGUE es CONDICION: no tiene despliegue)', () => {
  const con = (etapa) => (m) => { m.proyectos = [...m.proyectos, { ...FILA_010(m), etapa }]; };
  assert.equal(codigo(con(ETAPA(null, 'sin_dato', null))), 'OK');
  assert.equal(codigo(con(ETAPA('INTEGRA', 'dato', HACE_ALGO))), 'OK');
  assert.equal(codigo(con(ETAPA('DESPLIEGUE', 'dato', HACE_ALGO))), 'CONDICION');
});

test('alcance: la regla es por id de la fila de desarrollo; una fila de otra area con etapa SIN_DATO sigue pasando y 002 con fase no cambia su etapa', () => {
  assert.equal(codigo(enProyecto('i1', () => ({ etapa: ETAPA(null, 'sin_dato', null) }))), 'OK');
  assert.equal(codigo(enProyecto('002', () => ({ fase: 'Fase A', siguiente: 'PR 2' }))), 'OK');
});
