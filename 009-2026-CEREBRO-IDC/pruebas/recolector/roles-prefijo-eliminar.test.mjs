// Regla del prefijo «ELIMINAR» (solo tokens por rol, contrato monitor-4 v0.7): una conversacion titulada «ELIMINAR · <rol>» cuenta para ese rol
// en `tokens.por_rol`, pero el monitor, la BANDEJA y los mensajes entre sesiones NO aprenden la regla (siguen dando `null`). Datos inventados.
// Mutantes que ponen estas pruebas en rojo (probados en una copia):
//  - `normalizarRol` que aprendiera el prefijo: fallan las pruebas de «no aprenden» (normalizarRol, crearResolvedor, monitor, mensajes);
//  - `crearRolDe` que no use `rolDeTituloTokens`: fallan las pruebas de crearRolDe;
//  - `rolDeTituloTokens` que acepte «CEO IDC ELIMINAR» (el prefijo al final) o un prefijo distinto de `eliminar`: falla la lista de casos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizarRol, deducirRol, crearResolvedor, rolDeTituloTokens } from '../../recolector/roles.mjs';
import { crearRolDe } from '../../recolector/tokens-comun.mjs';
import { estadoInicial, aplicarLineas, contenidoDe, leerLinea } from '../../recolector/sesiones-incremental.mjs';
import { registrosDeSesiones } from '../../recolector/monitor-etapas.mjs';
import { conNombre, usuario, entrante } from './apoyo/transcripcion.mjs';

const TITULO = 'ELIMINAR · CEO IDC (hasta 23-12)';
const AHORA = Date.parse('2026-12-17T15:20:00Z');
const MIN = 60 * 1000;
const sinIndicios = () => ({ titulos: new Map(), nombres: new Map(), carpetas: new Map() });
const indicios = ({ titulo, nombre, carpeta } = {}) => {
  const i = sinIndicios();
  if (titulo !== undefined) i.titulos.set('c1', titulo);
  if (nombre !== undefined) i.nombres.set('c1', nombre);
  if (carpeta !== undefined) i.carpetas.set('c1', carpeta);
  return i;
};
const rolDe = (ind, contexto = {}) => crearRolDe(contexto, ind)('c1');

test('rolDeTituloTokens: «eliminar» + un rol de la tabla da ese rol; lo demas da null', () => {
  const casos = [
    [TITULO, 'ceo_idc'],
    ['ELIMINAR - Fábrica Cerebro', 'fabrica_cerebro'],
    ['Eliminar ceo idc', 'ceo_idc'],
    ['eliminar: Líder de Fábrica', 'lider'],
    ['  ELIMINAR   Desarrollo PI  ', 'desarrollo_pi'],
    ['ELIMINAR', null],
    ['ELIMINAR · Auditoría', null],
    ['CEO IDC ELIMINAR', null],
    ['ELIMINAR · ELIMINAR · CEO IDC', null],
    ['BORRAR · CEO IDC', null],
    ['ELIMINARCEO IDC', null],
    ['Eliminar [CEO IDC]', null],
  ];
  for (const [texto, rol] of casos) assert.equal(rolDeTituloTokens(texto), rol, texto);
});

test('rolDeTituloTokens: sin prefijo se comporta como normalizarRol; un valor que no es texto o es muy largo da null', () => {
  for (const t of ['CEO IDC', 'Líder de Fábrica', 'Fábrica Inv', 'algo inventado']) assert.equal(rolDeTituloTokens(t), normalizarRol(t), t);
  for (const t of [null, undefined, 7, {}, []]) assert.equal(rolDeTituloTokens(t), null);
  assert.equal(rolDeTituloTokens(`ELIMINAR · CEO IDC${' '.repeat(200)}`), null, 'el mismo largo maximo que normalizarRol');
});

test('crearRolDe: el titulo «ELIMINAR · CEO IDC (hasta 23-12)» cuenta como ceo_idc', () => {
  assert.equal(rolDe(indicios({ titulo: TITULO })), 'ceo_idc');
  assert.equal(rolDe(sinIndicios(), { estado: { sesiones: { c1: { titulo: 'ELIMINAR - Fábrica Cerebro' } } } }), 'fabrica_cerebro', 'tambien el titulo del estado de sesiones');
});

test('crearRolDe: «ELIMINAR» solo, «ELIMINAR · Auditoría» y «CEO IDC ELIMINAR» sin otra pista caen en otras', () => {
  for (const titulo of ['ELIMINAR', 'ELIMINAR · Auditoría', 'CEO IDC ELIMINAR']) assert.equal(rolDe(indicios({ titulo })), 'otras', titulo);
});

test('crearRolDe: el orden se conserva: linea ROL > nombre (from-name) > titulo > carpeta', () => {
  assert.equal(rolDe(indicios({ titulo: TITULO }), { roles: new Map([['c1', 'lider']]) }), 'lider', 'la linea ROL manda');
  assert.equal(rolDe(indicios({ titulo: TITULO, nombre: 'Fábrica PI' })), 'fabrica_pi', 'el from-name manda sobre el titulo');
  assert.equal(rolDe(indicios({ titulo: TITULO, nombre: 'ELIMINAR · Desarrollo Inv' })), 'desarrollo_inv', 'el prefijo tambien vale en el from-name');
  assert.equal(rolDe(indicios({ titulo: TITULO, carpeta: '-ficticio-cerebro' })), 'ceo_idc', 'el titulo manda sobre la carpeta');
  assert.equal(rolDe(indicios({ titulo: 'ELIMINAR · Auditoría', carpeta: '-ficticio-cerebro' })), 'desarrollo_cerebro', 'sin rol en el titulo cae la carpeta');
  assert.equal(rolDe(indicios({ titulo: 'Desarrollo PI' })), 'desarrollo_pi', 'sin prefijo, igual que antes');
});

test('no aprenden: normalizarRol, deducirRol y crearResolvedor dan null para «ELIMINAR · CEO IDC (hasta 23-12)»', () => {
  assert.equal(normalizarRol(TITULO), null);
  assert.equal(deducirRol({ nombres: [TITULO] }), null);
  assert.equal(deducirRol({ nombres: [TITULO, 'ELIMINAR - Fábrica Cerebro'], carpeta: null }), null);
  const estado = { sesiones: { s1: { titulo: TITULO, carpeta: null } }, nombres: { s1: TITULO } };
  assert.deepEqual(crearResolvedor(estado, new Map())('s1'), { rol: null, deducido: false });
});

test('no aprenden: el monitor (monitor-etapas y sesiones-incremental) no da rol a una sesion titulada «ELIMINAR · CEO IDC»', () => {
  const lineas = [conNombre('s-elim', TITULO), usuario('s-elim', AHORA - MIN, 'hola inventado')];
  const estado = aplicarLineas(estadoInicial(), lineas, { ahoraMs: AHORA });
  assert.deepEqual(registrosDeSesiones(estado, { roles: new Map() }), [], 'sin rol no hay registro de monitor');
  const c = contenidoDe(estado, { roles: new Map(), ahoraMs: AHORA });
  assert.deepEqual(c.actividad, {}, 'ni actividad por rol');
  assert.equal(c.deducidos.ceo_idc, undefined);
});

test('no aprenden: un mensaje entrante cuyo from-name es «ELIMINAR · CEO IDC (hasta 23-12)» no resuelve `de` (null)', () => {
  const l = leerLinea(entrante('s-fab', AHORA - MIN, 'hola inventado', TITULO), AHORA);
  assert.equal(l.mensajes.length, 1);
  assert.equal(l.mensajes[0].de, null);
  const control = leerLinea(entrante('s-fab', AHORA - MIN, 'hola inventado', 'CEO IDC'), AHORA);
  assert.equal(control.mensajes[0].de, 'ceo_idc', 'el control: sin prefijo, el rol se resuelve');
});
