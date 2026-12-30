// Contrato `monitor-6`: el `dueno` de una fila va ATADO a su `id` (el mapa fijo `DUENO_DE_PROYECTO` decide). Una fila de desarrollo con el dueño de otra,
// o con null, es CONDICION; una fila que no es de desarrollo (sin dueño en el mapa) solo admite null. Todo parte del fixture inventado, cambiado en memoria.
import test from 'node:test';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { validarMonitor } from '../../sitio/esquema/validar-monitor.mjs';
import { DUENO_DE_PROYECTO, LISTAS_MONITOR, TITULO_FIJO } from '../../sitio/esquema/monitor-esquema.mjs';

const FIXTURE = fs.readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
const base = () => JSON.parse(FIXTURE);
const codigo = (m) => {
  const r = validarMonitor(JSON.stringify(m));
  return r.ok ? 'OK' : r.codigo;
};
/** Una fila de desarrollo `id` con los campos que se indican; si el id no esta en el fixture se arma desde la 009 (monitor entero, ids unicos). */
const conFila = (id, cambio) => {
  const m = base();
  const hay = m.proyectos.some((p) => p.id === id);
  const modelo = m.proyectos.find((p) => p.id === '009');
  m.proyectos = hay ? m.proyectos : [...m.proyectos, { ...modelo, id, codigo: `[${id}]`, titulo: TITULO_FIJO[id], dueno: DUENO_DE_PROYECTO[id], etapa: { valor: null, origen: 'sin_dato', hace_min: null }, version: null }];
  m.proyectos = m.proyectos.map((p) => (p.id === id ? { ...p, ...cambio } : p));
  return m;
};

test('dueno atado al id: cada proyecto de desarrollo, con SU dueno del mapa, pasa (fixture y los seis ids)', () => {
  assert.equal(codigo(base()), 'OK', 'el fixture sigue validando');
  assert.equal(Object.keys(DUENO_DE_PROYECTO).length, LISTAS_MONITOR.proyecto.length);
  for (const [id, dueno] of Object.entries(DUENO_DE_PROYECTO)) assert.equal(codigo(conFila(id, { dueno })), 'OK', `${id} con ${dueno}`);
});

test('dueno atado al id: una fila 002 con el dueno de 009 (o de cualquier otro proyecto) es CONDICION', () => {
  assert.equal(codigo(conFila('002', { dueno: 'Fábrica Cerebro' })), 'CONDICION');
  for (const [id, propio] of Object.entries(DUENO_DE_PROYECTO)) {
    for (const ajeno of LISTAS_MONITOR.dueno.filter((d) => d !== propio)) assert.equal(codigo(conFila(id, { dueno: ajeno })), 'CONDICION', `${id} con ${ajeno}`);
  }
});

test('dueno atado al id: una fila de desarrollo con dueno null es CONDICION (el dueno no es opcional en ellas)', () => {
  for (const id of Object.keys(DUENO_DE_PROYECTO)) assert.equal(codigo(conFila(id, { dueno: null })), 'CONDICION', id);
});

test('dueno atado al id: una fila que no es de desarrollo solo admite null (cualquier dueno de la lista es CONDICION)', () => {
  const otras = base().proyectos.filter((p) => !Object.hasOwn(DUENO_DE_PROYECTO, p.id)).map((p) => p.id);
  assert.ok(otras.length >= 3, 'el fixture trae filas que no son de desarrollo');
  for (const id of otras) {
    assert.equal(codigo(conFila(id, { dueno: null })), 'OK', `${id} con null`);
    for (const d of LISTAS_MONITOR.dueno) assert.equal(codigo(conFila(id, { dueno: d })), 'CONDICION', `${id} con ${d}`);
  }
});

test('dueno atado al id: un dueno fuera de la lista sigue siendo LISTA (la forma se revisa antes que el cruce con el id)', () => {
  assert.equal(codigo(conFila('009', { dueno: 'Fulano Inventado' })), 'LISTA');
  assert.equal(codigo(conFila('009', { dueno: 7 })), 'TIPO');
});
