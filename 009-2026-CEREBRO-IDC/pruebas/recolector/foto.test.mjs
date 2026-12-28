import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { armarFoto, serializar } from '../../recolector/foto.mjs';
import { validarFoto } from '../../sitio/esquema/validar.mjs';
import { MAXIMO_EVENTOS_FOTO, TOPE_BANDEJA_ABIERTOS, MINUTO_MS } from '../../recolector/constantes.mjs';
import { AHORA, CUERPO, ev, NUL, accion, entradaFicticia } from './apoyo/foto-ficticia.mjs';
import { TOPE_TEXTO } from '../../recolector/texto.mjs';
import { TOPES } from '../../sitio/esquema/esquema.mjs';

/** La foto ficticia de pruebas/fixtures, reconstruida desde las entradas del armador. */
const FICTICIA = JSON.parse(fs.readFileSync(new URL('../fixtures/foto.ficticio.json', import.meta.url), 'utf8'));
const entrada = entradaFicticia;

test('foto: reproduce exactamente la foto ficticia cerebro-2, con las claves en el mismo orden', () => {
  const foto = armarFoto(entrada());
  assert.deepEqual(JSON.parse(JSON.stringify(foto)), FICTICIA);
  assert.equal(JSON.stringify(foto), JSON.stringify(FICTICIA));
  assert.ok(Object.isFrozen(foto));
});

test('foto: la foto armada pasa el validador real de cerebro-2', () => {
  const r = serializar(armarFoto(entrada()));
  assert.equal(validarFoto(r.valor.toString('utf8')).ok, true);
});

test('foto: la bandeja sale sin titulo ni cuerpo (se sirve sin login) y sin la clave interna', () => {
  const foto = armarFoto(entrada());
  assert.deepEqual(Object.keys(foto.bandeja[0]), ['de', 'para', 'fecha', 'titulo', 'cuerpo']);
  assert.equal(foto.bandeja[0].cuerpo, null, `${CUERPO.slice(0, 5)}: el cuerpo de la BANDEJA no sale`);
  assert.equal(foto.bandeja[0].titulo, null);
  assert.equal(foto.cabecera.bandeja_abiertos, 2);
  assert.equal(foto.nodos.lider.ultima_hora, '10:19');
  assert.equal(foto.nodos.ceo_idc.ultima_texto, null);
});

test('foto: bandejaAbiertos manda sobre el largo de la lista (la lista sale con a lo sumo 99 ítems)', () => {
  const item = { de: null, para: 'lider', clave: 'k', fecha: '1', titulo: 't', cuerpo: '' };
  const foto = armarFoto(entrada({ bandeja: Array.from({ length: 120 }, () => item), bandejaAbiertos: undefined }));
  assert.equal(foto.bandeja.length, 99);
  assert.equal(foto.cabecera.bandeja_abiertos, 99);
  assert.equal(armarFoto(entrada({ bandeja: [], bandejaAbiertos: 5 })).cabecera.bandeja_abiertos, 5);
});

test('foto: ningún texto de sesión o BANDEJA sale, de cualquier largo y con sustituto suelto; la fecha se corta a 40', () => {
  const foto = armarFoto(entrada({
    acciones: { lider: accion('10:19', `${'u'.repeat(400)}\ud800`) },
    bandeja: [{ de: null, para: 'lider', clave: 'k', fecha: 'f'.repeat(60), titulo: 't'.repeat(400), cuerpo: 'c'.repeat(TOPE_TEXTO + 500) }],
  }));
  assert.equal(foto.nodos.lider.ultima_texto, null);
  assert.equal(foto.nodos.lider.ultima_hora, '10:19', 'la hora de la ultima accion se conserva');
  assert.deepEqual([foto.bandeja[0].titulo, foto.bandeja[0].cuerpo], [null, null]);
  assert.equal(foto.bandeja[0].fecha.length, 40);
  assert.equal(validarFoto(serializar(foto).valor.toString('utf8')).ok, true);
});

test('foto (saturacion): bandeja_abiertos 98, 99, 100 y 150 salen como 98, 99, 99 y 99', () => {
  const casos = [[98, 98], [99, 99], [TOPE_BANDEJA_ABIERTOS + 1, 99], [TOPE_BANDEJA_ABIERTOS + 51, 99], [0, 0]];
  for (const [n, esperado] of casos) {
    assert.equal(armarFoto(entrada({ bandeja: [], bandejaAbiertos: n })).cabecera.bandeja_abiertos, esperado, String(n));
  }
});

test('foto: estado_general sale de Produccion y de ODIN', () => {
  assert.equal(armarFoto(entrada({ produccion: { estado: 'CAIDO', arriba: 0, total: 4 } })).cabecera.estado_general, 'FALLA');
  assert.equal(armarFoto(entrada({ produccion: { estado: 'DEGRADADO', arriba: 3, total: 4 } })).cabecera.estado_general, 'ATENCION');
  const viejo = ev('10:07').ms - 80 * 60 * 1000;
  assert.equal(armarFoto(entrada({ odin: { sincronizado: false, pendientes: '1_9', ultimaSyncMs: null, masViejoSinSubirMs: viejo } })).cabecera.estado_general, 'ATENCION');
  assert.equal(armarFoto(entrada({ odin: { sincronizado: false, pendientes: '1_9', ultimaSyncMs: null, masViejoSinSubirMs: null } })).cabecera.estado_general, 'NOMINAL');
});

test('foto: sin ultima sync, odin_ultima_sync es null', () => {
  const foto = armarFoto(entrada({ odin: { sincronizado: false, pendientes: '10_MAS', ultimaSyncMs: null, masViejoSinSubirMs: null } }));
  assert.equal(foto.cabecera.odin_ultima_sync, null);
  assert.equal(foto.cabecera.odin_pendientes, '10_MAS');
});

test('foto: lleva los 16 nodos (8 roles, 2 tareas, 5 integraciones y produccion), y ni direccion ni bandeja', () => {
  const nodos = Object.keys(armarFoto(entrada()).nodos);
  assert.deepEqual(nodos, ['ceo_idc', 'lider', 'fabrica_pi', 'desarrollo_pi', 'fabrica_inv', 'desarrollo_inv', 'fabrica_cerebro', 'desarrollo_cerebro',
    'auditoria', 'parte_diario', 'github', 'google_mcp', 'vps', 'cloudflare', 'telegram', 'produccion']);
});

test('foto: cada evento lleva sus doce claves y sin los milisegundos internos', () => {
  const foto = armarFoto(entrada());
  for (const e of foto.eventos) assert.deepEqual(Object.keys(e), ['hora', 'tipo', 'de', 'para', 'repo', 'producto', 'cantidad', 'texto', 'detalle', 'herramienta', 'objetivo', 'para_nombre']);
  assert.equal(JSON.stringify(foto).includes('"ms"'), false);
});

test('foto: no lleva mas de 200 eventos aunque la entrada traiga mas', () => {
  const muchos = Array.from({ length: MAXIMO_EVENTOS_FOTO + 3 }, (_, i) => ev('10:07', { tipo: 'ODIN_SYNC', de: 'bandeja', para: 'github', ...NUL, ms: AHORA - i * MINUTO_MS }));
  assert.equal(armarFoto(entrada({ eventos: muchos })).eventos.length, MAXIMO_EVENTOS_FOTO);
});

test('foto: la entrada no se modifica', () => {
  const e = entrada();
  const antes = JSON.stringify(e);
  armarFoto(e);
  assert.equal(JSON.stringify(e), antes);
});

test('serializar: devuelve un Buffer UTF-8 real (tildes y comillas sin \\u), JSON compacto y salto de línea final', () => {
  const r = serializar(armarFoto(entrada()));
  assert.equal(r.ok, true);
  assert.ok(Buffer.isBuffer(r.valor));
  const texto = r.valor.toString('utf8');
  assert.match(texto, /Fábrica Cerebro/);
  const conFecha = serializar(armarFoto(entrada({ bandeja: [{ de: null, para: 'lider', clave: 'k', fecha: 'ñandú «x»', titulo: 't', cuerpo: 'c' }] }))).valor.toString('utf8');
  assert.match(conFecha, /«x»/);
  assert.equal(texto.includes('\\u00'), false, 'sin escapes de tildes');
  assert.ok(Buffer.from(conFecha, 'utf8').includes(Buffer.from('ñ', 'utf8')));
  assert.ok(texto.endsWith('\n'));
  assert.equal(texto.indexOf('\n', 0), texto.indexOf('\n'));
  assert.deepEqual(JSON.parse(texto), FICTICIA);
  assert.ok(Object.isFrozen(r));
});

test('serializar: un texto con comillas, barra invertida, salto de línea o <script> se escapa como JSON y vuelve igual', () => {
  const duro = 'a"b\\c\nd\te <script>x</script> \u0000 😀 café';
  // la fecha de la bandeja es el unico texto libre que queda en la foto
  const foto = armarFoto(entrada({ bandeja: [{ de: null, para: 'lider', clave: 'k', fecha: duro.replace('\u0000', ''), titulo: 't', cuerpo: 'c' }] }));
  const r = serializar(foto);
  assert.equal(r.ok, true);
  const texto = r.valor.toString('utf8');
  assert.equal(texto.indexOf('\n'), texto.length - 1, 'una sola línea física');
  const esperado = duro.replace('\u0000', '').slice(0, TOPES.fecha);
  assert.equal(JSON.parse(texto).bandeja[0].fecha, esperado);
  const v = validarFoto(texto);
  assert.equal(v.ok, true);
  assert.equal(v.foto.bandeja[0].fecha, esperado);
});

test('serializar: la misma foto da siempre los mismos bytes', () => {
  const a = serializar(armarFoto(entrada())).valor;
  const b = serializar(armarFoto(entrada())).valor;
  assert.ok(a.equals(b));
});

test('serializar: no hay anidamiento mayor de 8 niveles ni se pasa de 1 MiB con 50 eventos y 99 ítems de texto lleno', () => {
  const eventos = Array.from({ length: MAXIMO_EVENTOS_FOTO }, (_, i) => ev('10:07', { tipo: 'COMMIT', de: 'desarrollo_inv', para: 'github', repo: 'gestion', producto: 'inversiones', cantidad: 99, texto: 't'.repeat(300), detalle: 'd'.repeat(4000), ms: AHORA - i * MINUTO_MS }));
  const item = { de: null, para: 'lider', clave: 'k', fecha: 'f'.repeat(40), titulo: 't'.repeat(300), cuerpo: 'c'.repeat(4000) };
  const r = serializar(armarFoto(entrada({ eventos, bandeja: Array.from({ length: 99 }, () => item) })));
  assert.equal(r.ok, true);
  assert.ok(r.valor.length < 1024 * 1024);
  assert.equal(validarFoto(r.valor.toString('utf8')).ok, true);
  const profundidad = (v) => (v !== null && typeof v === 'object' ? 1 + Math.max(0, ...Object.values(v).map(profundidad)) : 0);
  assert.ok(profundidad(JSON.parse(r.valor.toString('utf8'))) <= 8);
});

test('serializar: una entrada que no es objeto da ESQUEMA sin lanzar', () => {
  for (const x of [undefined, null, 5, 'texto']) assert.deepEqual({ ...serializar(x) }, { ok: false, codigo: 'ESQUEMA' });
});
