// cerebro-2 del mapa del flujo: 18 nodos, tipo INTEGRACION, claves herramienta, objetivo y para_nombre,
// SESION_MSG con para rol|null, tope de 200 eventos. Solo datos inventados.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validarFoto } from '../../sitio/esquema/validar.mjs';
import { LISTAS, EVENTOS_MAX, TOPES, TAMANO_MAX_BYTES } from '../../sitio/esquema/esquema.mjs';
import { conCambio, fotoObjeto } from './apoyo.mjs';

const ok = (t) => assert.equal(validarFoto(t).ok, true, JSON.stringify(validarFoto(t)));
const mal = (t, codigo) => assert.deepEqual(validarFoto(t), { ok: false, codigo });
const base = () => ({ hora: '10:00', tipo: 'INTEGRACION', de: 'lider', para: 'github', repo: null, producto: null, cantidad: null, texto: null, detalle: null, herramienta: 'gh pr create', objetivo: '7', para_nombre: null });
const conEv = (ev) => conCambio((f) => { f.eventos.unshift(ev); });

test('listas: 18 nodos, estado_integracion y los nuevos valores', () => {
  assert.equal(LISTAS.nodo.length, 18);
  for (const n of ['google_mcp', 'vps', 'cloudflare', 'telegram', 'auditoria', 'parte_diario']) assert.ok(LISTAS.nodo.includes(n), n);
  assert.deepEqual([...LISTAS.estado_integracion], ['USADA', 'SIN_USO']);
  assert.ok(LISTAS.tipo_evento.includes('INTEGRACION'));
  assert.equal(EVENTOS_MAX, 200);
});

test('nodos: la foto ficticia trae los 16 nodos de datos y pasa', () => {
  const f = fotoObjeto();
  assert.equal(Object.keys(f.nodos).length, 16);
  ok(JSON.stringify(f));
});

test('nodos: falta un nodo nuevo, sobra uno o tiene otra clave: CAMPO', () => {
  for (const n of ['google_mcp', 'vps', 'cloudflare', 'telegram', 'auditoria', 'parte_diario']) {
    mal(conCambio((f) => { delete f.nodos[n]; }), 'CAMPO');
  }
  mal(conCambio((f) => { f.nodos.otro = { estado: 'USADA', ultima_hora: null, ultima_texto: null }; }), 'CAMPO');
  mal(conCambio((f) => { f.nodos.vps.extra = 1; }), 'CAMPO');
});

test('integraciones: estado USADA o SIN_USO; otro valor es LISTA; la hora se conserva sin texto y el texto se rechaza', () => {
  ok(conCambio((f) => { f.nodos.cloudflare.estado = 'USADA'; f.nodos.cloudflare.ultima_hora = '10:00'; f.nodos.cloudflare.ultima_texto = null; }));
  mal(conCambio((f) => { f.nodos.vps.estado = 'TRABAJANDO'; }), 'LISTA');
  ok(conCambio((f) => { f.nodos.vps.ultima_hora = null; })); // ya no hay coherencia hora-texto
  mal(conCambio((f) => { f.nodos.cloudflare.ultima_texto = 'x'; }), 'CONDICION');
  mal(conCambio((f) => { f.nodos.telegram.ultima_texto = 'x'.repeat(TOPES.titulo + 1); f.nodos.telegram.ultima_hora = '10:00'; }), 'CONDICION');
  mal(conCambio((f) => { f.nodos.github.commits_hoy = 'doce'; }), 'TIPO');
});

test('tareas programadas: tienen la forma de un rol (estado_rol, rol_deducido) y no admiten estado de integración', () => {
  mal(conCambio((f) => { f.nodos.auditoria.estado = 'USADA'; }), 'LISTA');
  mal(conCambio((f) => { delete f.nodos.parte_diario.rol_deducido; }), 'CAMPO');
});

test('roles: rol_deducido es booleano', () => {
  ok(conCambio((f) => { f.nodos.lider.rol_deducido = true; }));
  mal(conCambio((f) => { f.nodos.lider.rol_deducido = 'si'; }), 'TIPO');
  mal(conCambio((f) => { f.nodos.lider.rol_deducido = null; }), 'TIPO');
  mal(conCambio((f) => { delete f.nodos.lider.rol_deducido; }), 'CAMPO');
});

test('eventos: todos llevan herramienta, objetivo y para_nombre; sin ellas es CAMPO', () => {
  for (const k of ['herramienta', 'objetivo', 'para_nombre']) mal(conCambio((f) => { delete f.eventos[0][k]; }), 'CAMPO');
  assert.equal(Object.keys(fotoObjeto().eventos[0]).length, 12);
});

test('INTEGRACION válida: de rol o tarea, para cada integración, producto o null, herramienta de la lista y detalle siempre null', () => {
  ok(conEv(base()));
  for (const para of ['github', 'google_mcp', 'vps', 'cloudflare', 'telegram']) ok(conEv({ ...base(), para }));
  for (const de of ['auditoria', 'parte_diario', 'ceo_idc', 'desarrollo_cerebro']) ok(conEv({ ...base(), de }));
  ok(conEv({ ...base(), producto: 'cerebro', objetivo: null, detalle: null }));
  mal(conEv({ ...base(), detalle: 'gh pr create --title «x» <b>' }), 'CONDICION'); // el comando completo ya no viaja
});

test('INTEGRACION inválida: de/para fuera de lista o null, herramienta ausente, texto, repo o cantidad: CONDICION o LISTA', () => {
  for (const c of [{ de: null }, { de: 'github' }, { de: 'bandeja' }, { para: 'produccion' }, { para: 'lider' }, { para: null },
    { herramienta: null }, { herramienta: 'cualquier-cosa' }, { objetivo: 'host.example' }, { detalle: 'x' }, { texto: 'x' }, { repo: 'codigo' }, { cantidad: 1 }, { para_nombre: 'x' }]) {
    assert.deepEqual(validarFoto(conEv({ ...base(), ...c })), { ok: false, codigo: 'CONDICION' }, JSON.stringify(c));
  }
});

test('INTEGRACION: herramienta de la lista (la mayor, de 80 o menos) y objetivo numérico; texto libre, nombres largos y comandos se rechazan', () => {
  ok(conEv({ ...base(), herramienta: 'wrangler pages deploy', objetivo: '123456789' }));
  mal(conEv({ ...base(), objetivo: '1234567890' }), 'CONDICION');
  mal(conEv({ ...base(), herramienta: 'h'.repeat(80) }), 'CONDICION');
  mal(conEv({ ...base(), herramienta: 'h'.repeat(81) }), 'RANGO');
  mal(conEv({ ...base(), objetivo: 'o'.repeat(TOPES.titulo) }), 'CONDICION');
  mal(conEv({ ...base(), detalle: 'd'.repeat(TOPES.texto) }), 'CONDICION');
  mal(conEv({ ...base(), detalle: 'd'.repeat(4001) }), 'RANGO');
});

test('herramienta y objetivo fuera de INTEGRACION deben ser null', () => {
  const commit = { hora: '10:00', tipo: 'COMMIT', de: null, para: 'github', repo: 'codigo', producto: null, cantidad: 1, texto: null, detalle: null, herramienta: null, objetivo: null, para_nombre: null };
  ok(conEv(commit));
  mal(conEv({ ...commit, herramienta: 'x' }), 'CONDICION');
  mal(conEv({ ...commit, objetivo: 'x' }), 'CONDICION');
  mal(conEv({ ...commit, para_nombre: 'x' }), 'CONDICION');
});

test('SESION_MSG: para es rol o null y para_nombre es solo el nombre de un rol (o null); el rol resuelto y el nombre pueden ir juntos', () => {
  const m = { hora: '10:00', tipo: 'SESION_MSG', de: 'lider', para: 'fabrica_cerebro', repo: null, producto: null, cantidad: null, texto: null, detalle: null, herramienta: null, objetivo: null, para_nombre: 'Fábrica Cerebro' };
  ok(conEv(m));
  ok(conEv({ ...m, para: null, para_nombre: 'Desarrollo PI' }));
  mal(conEv({ ...m, para: null, para_nombre: 'Nombre sin resolver <b>' }), 'CONDICION');
  mal(conEv({ ...m, para_nombre: 'n'.repeat(80) }), 'CONDICION');
  mal(conEv({ ...m, para_nombre: 'n'.repeat(81) }), 'RANGO');
  ok(conEv({ ...m, para_nombre: null })); // un destino que no es un rol sale null
  mal(conEv({ ...m, para: 'Nombre libre' }), 'LISTA');
  assert.deepEqual(validarFoto(conEv({ ...m, para: 'github' })), { ok: false, codigo: 'CONDICION' });
});

test('hasta 200 eventos pasa y 201 es RANGO; la foto sigue limitada a 1 MiB', () => {
  const ev = { ...base(), detalle: null };
  ok(conCambio((f) => { f.eventos = Array.from({ length: EVENTOS_MAX }, () => ev); }));
  mal(conCambio((f) => { f.eventos = Array.from({ length: 201 }, () => ev); }), 'RANGO');
  // el tamaño se mide antes de leer el contenido: con un relleno de espacios pasa de 1 MiB (con todos los textos en null ya no se llega con datos)
  mal(`${conCambio((f) => { f.eventos = Array.from({ length: EVENTOS_MAX }, () => ev); })}${' '.repeat(TAMANO_MAX_BYTES)}`, 'TAMANO');
});
