// Cierres del validador de `monitor-6` (decididos por Fabrica Cerebro para este PR):
// (1) `eventos[].proyecto` deja de ser texto libre y pasa a la lista cerrada `proyecto_publico` (o null), como ya hacia el evento del historial;
// (2) el validador impone el ALCANCE de la etapa: 002, 006 y 007 SIEMPRE traen etapa SIN_DATO; 008, 009 y 010 siguen su regla de siempre.
// Todo parte del fixture inventado del contrato, cambiado en memoria. Datos inventados.
import test from 'node:test';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { validarMonitor, validarEventoHistorial } from '../../sitio/esquema/validar-monitor.mjs';
import { LISTAS_MONITOR } from '../../sitio/esquema/monitor-esquema.mjs';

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

// ---- (1) eventos[].proyecto ----
test('eventos[].proyecto: el fixture (proyectos publicos y null) pasa; cada proyecto publico presente en la lista de filas pasa', () => {
  assert.equal(validar(base()).ok, true);
  const publicos = [...LISTAS_MONITOR.proyecto_publico];
  assert.deepEqual(publicos, ['002', '006', '007', '009', '010']);
  for (const id of publicos) {
    const m = base();
    if (id === '010') m.proyectos = [...m.proyectos, FILA_010(m)];
    conEvento(id)(m);
    assert.equal(validar(m).ok, true, id);
  }
});

test('eventos[].proyecto: un proyecto fuera de la lista publica es LISTA (008, ids de otras filas, texto libre, nombres, rutas, HTML, vacio)', () => {
  const malos = ['008', 'i2', 'c5', 'v1', 'x1', '999', '9', '0099', '[009]', 'Cerebro', 'Fulano', '/Users/x/y', '<b>009</b>', '009 ', '', 'ABCDEFGHIJKL'];
  for (const p of malos) assert.equal(codigo(conEvento(p)), 'LISTA', JSON.stringify(p));
});

test('eventos[].proyecto: un valor que no es texto ni null es TIPO; un proyecto de la lista que no es una fila sigue siendo CONDICION', () => {
  for (const p of [9, true, ['009'], { id: '009' }]) assert.equal(codigo(conEvento(p)), 'TIPO', JSON.stringify(p));
  assert.equal(codigo((m) => { m.proyectos = m.proyectos.filter((p) => p.id !== '006'); conEvento('006')(m); }), 'CONDICION');
});

test('eventos[].proyecto: el evento del historial ya usaba la misma lista (control: 008 se rechaza igual alli)', () => {
  const evento = { ms: 1_800_000_000_000, proyecto: '008', tipo: 'COMMIT', etapa: 'INTEGRA', rol: null, titulo: null };
  assert.equal(validarEventoHistorial(evento).ok, false);
  assert.equal(validarEventoHistorial({ ...evento, proyecto: '009' }).ok, true);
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
