// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tsDeHora, armarFlujo, encender, eventosNuevos, primeraLinea, VENTANA_MS } from '../../sitio/app/grafo-eventos.mjs';
import { evento } from './foto-grafo.mjs';

const GENERADA_MS = Date.UTC(2026, 11, 17, 15, 20); // 10:20 en Bogotá
const MIN = 60 * 1000;
const AHORA = GENERADA_MS + 2 * MIN; // 10:22

test('tsDeHora: la hora de hoy, y una hora posterior a la foto es de ayer', () => {
  assert.equal(tsDeHora('10:15', GENERADA_MS), GENERADA_MS - 5 * MIN);
  assert.equal(tsDeHora('10:20', GENERADA_MS), GENERADA_MS);
  assert.equal(tsDeHora('23:50', GENERADA_MS), GENERADA_MS - (10 * 60 + 30) * MIN);
  assert.equal(tsDeHora('10:21', GENERADA_MS), GENERADA_MS - (24 * 60 - 1) * MIN);
  assert.equal(tsDeHora('00:00', GENERADA_MS), GENERADA_MS - (10 * 60 + 20) * MIN);
});

test('primeraLinea: la primera línea no vacía, sin espacios de los lados; vacío si no hay texto', () => {
  assert.equal(primeraLinea('uno\ndos'), 'uno');
  assert.equal(primeraLinea('\n  uno  \ndos'), 'uno');
  assert.equal(primeraLinea(null), '');
  assert.equal(primeraLinea(''), '');
});

/** @param {Record<string, unknown>} p */
const uno = (p) => armarFlujo([evento({ hora: '10:19', ...p })], GENERADA_MS)[0];

test('aristas: SESION_MSG, MENSAJE, CIERRE, COMMIT, INTEGRACION y ODIN_SYNC con origen y destino traen ruta; el resto no', () => {
  const con = [
    ['SESION_MSG', { de: 'lider', para: 'fabrica_cerebro', para_nombre: 'x' }, 1],
    ['MENSAJE', { de: 'ceo_idc', para: 'lider', texto: 't' }, 1],
    ['CIERRE', { de: 'ceo_idc', para: 'lider', texto: 't' }, 1],
    ['COMMIT', { de: 'desarrollo_cerebro', para: 'github', repo: 'codigo', cantidad: 2, texto: 'feat' }, 3],
    ['INTEGRACION', { de: 'desarrollo_inv', para: 'vps', herramienta: 'Bash', objetivo: 'ssh x' }, 6],
    ['ODIN_SYNC', { de: 'bandeja', para: 'github' }, 1],
  ];
  for (const [tipo, p, tramos] of con) {
    const e = uno({ tipo, ...p });
    assert.ok(e.ruta !== null, tipo);
    assert.equal(e.ruta.tramos.length, tramos, tipo);
  }
  const sin = [
    ['MENSAJE sin origen', { tipo: 'MENSAJE', de: null, para: 'lider', texto: 't' }],
    ['SESION_MSG sin origen', { tipo: 'SESION_MSG', de: null, para: 'lider', para_nombre: 'x' }],
    ['SESION_MSG sin destino', { tipo: 'SESION_MSG', de: 'lider', para: null, para_nombre: 'otro' }],
    ['COMMIT sin origen', { tipo: 'COMMIT', de: null, para: 'github', repo: 'odin', cantidad: 1 }],
    ['SESION', { tipo: 'SESION', de: 'lider', texto: 't' }],
    ['CAIDA', { tipo: 'CAIDA', para: 'produccion', producto: 'pi' }],
    ['RECUPERA', { tipo: 'RECUPERA', para: 'produccion', producto: 'pi' }],
  ];
  for (const [nombre, p] of sin) assert.equal(uno(p).ruta, null, nombre);
});

test('título «{de} → {para} · {hh:mm} · {frase cerrada}»; ni el texto, ni el detalle ni el objetivo de sesión se usan; un SESION_MSG es solo la flecha', () => {
  const e = uno({ tipo: 'SESION_MSG', hora: '22:31', de: 'lider', para: 'fabrica_cerebro', para_nombre: 'x' });
  assert.equal(e.titulo, 'Líder de Fábrica → Fábrica Cerebro · 22:31 · SESIÓN');
  assert.equal(e.completo, 'SESIÓN');
  assert.ok(e.ruta !== null, 'sin texto sigue siendo una flecha del grafo');
  const m = uno({ tipo: 'MENSAJE', de: 'ceo_idc', para: 'lider', texto: 'Título', detalle: 'Cuerpo' });
  assert.equal(m.primera, 'mensaje nuevo en la BANDEJA', 'el texto de sesión no se usa: solo la frase cerrada del tipo');
  assert.equal(m.completo, 'mensaje nuevo en la BANDEJA');
  const i = uno({ tipo: 'INTEGRACION', de: 'desarrollo_inv', para: 'vps', herramienta: 'Bash', objetivo: 'ssh x', detalle: 'ssh x uptime' });
  assert.equal(i.primera, 'Bash', 'la herramienta sí; el objetivo y el detalle no');
  assert.equal(i.completo, 'Bash');
  assert.equal(uno({ tipo: 'INTEGRACION', de: 'lider', para: 'vps' }).completo, 'llamada', 'sin herramienta no se inventa una');
  assert.equal(uno({ tipo: 'COMMIT', de: 'lider', para: 'github', repo: 'codigo', cantidad: 3, texto: 'feat: x' }).primera, '3 commits nuevos');
});

test('color del punto: turquesa entre agentes, ámbar hacia integraciones, violeta hacia Dirección', () => {
  assert.equal(uno({ tipo: 'MENSAJE', de: 'ceo_idc', para: 'lider', texto: 't' }).color, '');
  assert.equal(uno({ tipo: 'INTEGRACION', de: 'lider', para: 'github', herramienta: 'Bash' }).color, 'int');
  assert.equal(uno({ tipo: 'INTEGRACION', de: 'lider', para: 'cloudflare', herramienta: 'Bash' }).color, 'int');
  assert.equal(uno({ tipo: 'MENSAJE', de: 'lider', para: 'telegram', texto: 't' }).color, 'int');
});

test('encender: cada tramo de la ruta y sus dos extremos, 5 minutos; pasados los 5 minutos, nada', () => {
  const f = armarFlujo([evento({ hora: '10:19', tipo: 'COMMIT', de: 'desarrollo_cerebro', para: 'github', repo: 'codigo', cantidad: 1, texto: 'a' })], GENERADA_MS);
  const e = encender(f, AHORA);
  assert.deepEqual([...e.lineas.keys()].sort(), ['bandeja-github', 'fabrica_cerebro-bandeja', 'fabrica_cerebro-desarrollo_cerebro']);
  assert.deepEqual([...e.cajas.keys()].sort(), ['desarrollo_cerebro', 'github']);
  const tarde = encender(f, GENERADA_MS - MIN + VENTANA_MS);
  assert.equal(tarde.lineas.size, 0);
  assert.equal(tarde.cajas.size, 0);
  assert.equal(encender(f, GENERADA_MS - MIN + VENTANA_MS - 1).lineas.size, 3);
});

test('encender: un evento sin ruta (SESION) enciende solo su caja', () => {
  const e = encender(armarFlujo([evento({ hora: '10:20', tipo: 'SESION', de: 'lider', texto: 't' })], GENERADA_MS), AHORA);
  assert.equal(e.lineas.size, 0);
  assert.deepEqual([...e.cajas.keys()], ['lider']);
});

test('brillo sin duplicar: dos rutas que comparten tramo dan UNA línea encendida, con el nivel del evento más reciente', () => {
  const a = evento({ hora: '10:20', tipo: 'MENSAJE', de: 'ceo_idc', para: 'lider', texto: 'nuevo' });
  const b = evento({ hora: '10:18', tipo: 'MENSAJE', de: 'ceo_idc', para: 'fabrica_inv', texto: 'viejo' });
  const e = encender(armarFlujo([a, b], GENERADA_MS), AHORA);
  assert.deepEqual([...e.lineas.keys()].sort(), ['ceo_idc-lider', 'lider-fabrica_inv']);
  const compartida = e.lineas.get('ceo_idc-lider');
  assert.equal(compartida?.nivel, 'l2');
  assert.equal(compartida?.eventos.length, 2);
  assert.equal(compartida?.eventos[0].texto, 'nuevo');
  assert.equal(e.lineas.get('lider-fabrica_inv')?.nivel, 'l3');
});

test('niveles de brillo por antigüedad: l1 menos de 90 s, l2 menos de 3 min, l3 menos de 5 min', () => {
  const f = armarFlujo([evento({ hora: '10:20', tipo: 'ODIN_SYNC', de: 'bandeja', para: 'github' })], GENERADA_MS);
  assert.equal(encender(f, GENERADA_MS + 89000).lineas.get('bandeja-github')?.nivel, 'l1');
  assert.equal(encender(f, GENERADA_MS + 90000).lineas.get('bandeja-github')?.nivel, 'l2');
  assert.equal(encender(f, GENERADA_MS + 3 * MIN).lineas.get('bandeja-github')?.nivel, 'l3');
});

test('eventosNuevos: la primera lectura no anima nada (recargar no reanima lo ya visto)', () => {
  const f = armarFlujo([evento({ hora: '10:20', tipo: 'ODIN_SYNC', de: 'bandeja', para: 'github' })], GENERADA_MS);
  const r = eventosNuevos(null, f);
  assert.deepEqual(r.nuevos, []);
  assert.equal(r.vistos.size, 1);
});

test('eventosNuevos: de la segunda lectura en adelante, solo los del lote, del más viejo al más nuevo', () => {
  const e1 = evento({ hora: '10:10', tipo: 'ODIN_SYNC', de: 'bandeja', para: 'github' });
  const e2 = evento({ hora: '10:19', tipo: 'MENSAJE', de: 'ceo_idc', para: 'lider', texto: 'a' });
  const e3 = evento({ hora: '10:20', tipo: 'MENSAJE', de: 'lider', para: 'ceo_idc', texto: 'b' });
  const primera = eventosNuevos(null, armarFlujo([e1], GENERADA_MS));
  const segunda = eventosNuevos(primera.vistos, armarFlujo([e3, e2, e1], GENERADA_MS));
  assert.deepEqual(segunda.nuevos.map((e) => e.texto), ['a', 'b']);
  const tercera = eventosNuevos(segunda.vistos, armarFlujo([e3, e2, e1], GENERADA_MS));
  assert.deepEqual(tercera.nuevos, []);
});

test('eventosNuevos: dos eventos idénticos cuentan por separado; el segundo, si llega después, es nuevo', () => {
  const e = evento({ hora: '10:20', tipo: 'ODIN_SYNC', de: 'bandeja', para: 'github' });
  const a = eventosNuevos(null, armarFlujo([e], GENERADA_MS));
  const b = eventosNuevos(a.vistos, armarFlujo([e, e], GENERADA_MS));
  assert.equal(b.nuevos.length, 1);
});

test('eventosNuevos: los que no tienen ruta (nada que recorrer) no se animan, pero se dan por vistos', () => {
  const s = evento({ hora: '10:20', tipo: 'SESION', de: 'lider', texto: 'x' });
  const a = eventosNuevos(new Map(), armarFlujo([], GENERADA_MS));
  const b = eventosNuevos(a.vistos, armarFlujo([s], GENERADA_MS));
  assert.deepEqual(b.nuevos, []);
  assert.equal(b.vistos.size, 1);
});

const DESPLIEGUE = evento({ hora: '10:19', tipo: 'DESPLIEGUE', repo: 'cerebro', producto: 'cerebro', texto: '4c1d7a90b2e3 · EN PRODUCCIÓN' });

test('DESPLIEGUE: la ruta es GitHub · CI → Dirección → Producción, con sus dos tramos y su título', () => {
  const e = armarFlujo([DESPLIEGUE], GENERADA_MS)[0];
  assert.deepEqual(e.ruta?.nodos, ['github', 'direccion', 'produccion']);
  assert.deepEqual(e.ruta?.tramos.map((t) => t.id), ['github-direccion', 'direccion-produccion']);
  assert.equal(e.titulo, 'GitHub · CI → Ship · Producción · 10:19 · 4c1d7a90b2e3 · EN PRODUCCIÓN');
  assert.equal(e.color, '');
});

test('DESPLIEGUE: enciende los dos tramos y las cajas GitHub y Producción durante 5 minutos, y luego nada', () => {
  const f = armarFlujo([DESPLIEGUE], GENERADA_MS);
  const e = encender(f, GENERADA_MS + MIN);
  assert.deepEqual([...e.lineas.keys()].sort(), ['direccion-produccion', 'github-direccion']);
  assert.deepEqual([...e.cajas.keys()].sort(), ['github', 'produccion']);
  assert.equal(encender(f, GENERADA_MS + 6 * MIN).lineas.size, 0);
});

test('DESPLIEGUE: solo se anima si es nuevo en el lote (no en la primera lectura ni ya visto)', () => {
  const previo = armarFlujo([evento({ hora: '10:10', tipo: 'ODIN_SYNC', de: 'bandeja', para: 'github' })], GENERADA_MS);
  const primera = eventosNuevos(null, armarFlujo([DESPLIEGUE], GENERADA_MS));
  assert.deepEqual(primera.nuevos, [], 'primera lectura');
  const base = eventosNuevos(null, previo);
  const con = eventosNuevos(base.vistos, armarFlujo([DESPLIEGUE, ...previo], GENERADA_MS));
  assert.deepEqual(con.nuevos.map((e) => e.tipo), ['DESPLIEGUE'], 'nuevo en el lote');
  const otra = eventosNuevos(con.vistos, armarFlujo([DESPLIEGUE, ...previo], GENERADA_MS));
  assert.deepEqual(otra.nuevos, [], 'ya visto');
});
