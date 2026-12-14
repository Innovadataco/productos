import test from 'node:test';
import assert from 'node:assert/strict';
import { armarFoto, serializar } from '../../recolector/foto.mjs';
import { MAXIMO_EVENTOS_FOTO, TOPE_BANDEJA_ABIERTOS, MINUTO_MS } from '../../recolector/constantes.mjs';

/** Foto ficticia de la FORMA §10, reconstruida desde las entradas del armador. */
const AHORA = Date.parse('2026-12-17T15:20:00Z');
/** `hora` es la hora de Bogota (las 5 horas de desfase se suman aqui). */
const ev = (hora, extra) => ({ ms: Date.parse(`2026-12-17T${hora}:00Z`) + 5 * 60 * MINUTO_MS, ...extra });
const NUL = { repo: null, producto: null, cantidad: null };

function entrada(cambios = {}) {
  return {
    ahoraMs: AHORA,
    bandejaAbiertos: 3,
    roles: {
      ceo_idc: 'ESPERANDO', lider: 'TRABAJANDO', fabrica_pi: 'EN_PAUSA', desarrollo_pi: 'EN_PAUSA', fabrica_inv: 'ACTIVO',
      desarrollo_inv: 'TRABAJANDO', fabrica_cerebro: 'ACTIVO', desarrollo_cerebro: 'TRABAJANDO',
    },
    odin: { sincronizado: true, pendientes: '0', ultimaSyncMs: ev('10:07').ms, masViejoSinSubirMs: null },
    commitsHoy: 12,
    produccion: { estado: 'SANO', arriba: 4, total: 4 },
    eventos: [
      ev('10:15', { tipo: 'COMMIT', de: 'desarrollo_cerebro', para: 'github', repo: 'codigo', producto: 'cerebro', cantidad: 2 }),
      ev('10:07', { tipo: 'ODIN_SYNC', de: 'bandeja', para: 'github', ...NUL }),
      ev('10:01', { tipo: 'CIERRE', de: 'ceo_idc', para: 'lider', ...NUL }),
      ev('09:58', { tipo: 'MENSAJE', de: 'ceo_idc', para: 'lider', ...NUL }),
      ev('09:40', { tipo: 'RECUPERA', de: null, para: 'produccion', repo: null, producto: 'bi', cantidad: null }),
    ],
    ...cambios,
  };
}

const FICTICIA = {
  esquema: 'cerebro-1',
  generada: '2026-12-17T10:20-05:00',
  cabecera: { estado_general: 'NOMINAL', bandeja_abiertos: 3, odin_sincronizado: true, odin_pendientes: '0', odin_ultima_sync: '10:07' },
  nodos: {
    ceo_idc: { estado: 'ESPERANDO' }, lider: { estado: 'TRABAJANDO' }, fabrica_pi: { estado: 'EN_PAUSA' },
    desarrollo_pi: { estado: 'EN_PAUSA' }, fabrica_inv: { estado: 'ACTIVO' }, desarrollo_inv: { estado: 'TRABAJANDO' },
    fabrica_cerebro: { estado: 'ACTIVO' }, desarrollo_cerebro: { estado: 'TRABAJANDO' },
    github: { commits_hoy: 12 }, produccion: { estado: 'SANO', arriba: 4, total: 4 },
  },
  eventos: [
    { hora: '10:15', tipo: 'COMMIT', de: 'desarrollo_cerebro', para: 'github', repo: 'codigo', producto: 'cerebro', cantidad: 2 },
    { hora: '10:07', tipo: 'ODIN_SYNC', de: 'bandeja', para: 'github', repo: null, producto: null, cantidad: null },
    { hora: '10:01', tipo: 'CIERRE', de: 'ceo_idc', para: 'lider', repo: null, producto: null, cantidad: null },
    { hora: '09:58', tipo: 'MENSAJE', de: 'ceo_idc', para: 'lider', repo: null, producto: null, cantidad: null },
    { hora: '09:40', tipo: 'RECUPERA', de: null, para: 'produccion', repo: null, producto: 'bi', cantidad: null },
  ],
};

test('foto: reproduce exactamente la foto ficticia de la FORMA §10, con las claves en el mismo orden', () => {
  const foto = armarFoto(entrada());
  assert.deepEqual(JSON.parse(JSON.stringify(foto)), FICTICIA);
  assert.equal(JSON.stringify(foto), JSON.stringify(FICTICIA));
  assert.ok(Object.isFrozen(foto));
});

test('foto (saturacion): bandeja_abiertos 98, 99, 100 y 150 salen como 98, 99, 99 y 99', () => {
  const casos = [[98, 98], [99, 99], [TOPE_BANDEJA_ABIERTOS + 1, 99], [TOPE_BANDEJA_ABIERTOS + 51, 99], [0, 0]];
  for (const [n, esperado] of casos) {
    assert.equal(armarFoto(entrada({ bandejaAbiertos: n })).cabecera.bandeja_abiertos, esperado, String(n));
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

test('foto: lleva los 8 roles mas github y produccion, y ni direccion ni bandeja', () => {
  const nodos = Object.keys(armarFoto(entrada()).nodos);
  assert.deepEqual(nodos, ['ceo_idc', 'lider', 'fabrica_pi', 'desarrollo_pi', 'fabrica_inv', 'desarrollo_inv', 'fabrica_cerebro', 'desarrollo_cerebro', 'github', 'produccion']);
});

test('foto: cada evento lleva sus siete claves y sin los milisegundos internos', () => {
  const foto = armarFoto(entrada());
  for (const e of foto.eventos) assert.deepEqual(Object.keys(e), ['hora', 'tipo', 'de', 'para', 'repo', 'producto', 'cantidad']);
  assert.equal(JSON.stringify(foto).includes('"ms"'), false);
});

test('foto: no lleva mas de 50 eventos aunque la entrada traiga mas', () => {
  const muchos = Array.from({ length: MAXIMO_EVENTOS_FOTO + 3 }, (_, i) => ev('10:07', { tipo: 'ODIN_SYNC', de: 'bandeja', para: 'github', ...NUL, ms: AHORA - i * MINUTO_MS }));
  assert.equal(armarFoto(entrada({ eventos: muchos })).eventos.length, MAXIMO_EVENTOS_FOTO);
});

test('foto: la entrada no se modifica', () => {
  const e = entrada();
  const antes = JSON.stringify(e);
  armarFoto(e);
  assert.equal(JSON.stringify(e), antes);
});

test('serializar: devuelve un Buffer ASCII imprimible, sin ningun escape (sin barra invertida) y con salto de linea final', () => {
  const r = serializar(armarFoto(entrada()));
  assert.equal(r.ok, true);
  assert.ok(Buffer.isBuffer(r.valor));
  const texto = r.valor.toString('latin1');
  assert.equal(texto.includes('\\'), false);
  assert.match(texto, /^[\x20-\x7e]+\n?$/);
  assert.ok(texto.endsWith('\n'));
  assert.equal(texto.indexOf('\n'), texto.length - 1);
  assert.deepEqual(JSON.parse(texto), FICTICIA);
  assert.ok(Object.isFrozen(r));
});

test('serializar: la misma foto da siempre los mismos bytes', () => {
  const a = serializar(armarFoto(entrada())).valor;
  const b = serializar(armarFoto(entrada())).valor;
  assert.ok(a.equals(b));
});

test('serializar: un texto con comillas, barra invertida, salto de linea o fuera de ASCII no se emite', () => {
  const malos = ['a"b', 'a\\b', 'a\nb', 'a\tb', 'café', '😀', 'a\u0000b', '\u007f'];
  for (const m of malos) {
    const foto = armarFoto(entrada());
    const hostil = { ...foto, cabecera: { ...foto.cabecera, odin_pendientes: m } };
    assert.deepEqual({ ...serializar(hostil) }, { ok: false, codigo: 'ESQUEMA' }, JSON.stringify(m));
  }
});

test('serializar: no hay anidamiento mayor de 8 niveles ni se pasa de 64 KB con 50 eventos', () => {
  const eventos = Array.from({ length: MAXIMO_EVENTOS_FOTO }, (_, i) => ev('10:07', { tipo: 'COMMIT', de: 'desarrollo_inv', para: 'github', repo: 'gestion', producto: 'inversiones', cantidad: 99, ms: AHORA - i * MINUTO_MS }));
  const r = serializar(armarFoto(entrada({ eventos })));
  assert.equal(r.ok, true);
  assert.ok(r.valor.length < 64 * 1024);
  const profundidad = (v) => (v !== null && typeof v === 'object' ? 1 + Math.max(0, ...Object.values(v).map(profundidad)) : 0);
  assert.ok(profundidad(JSON.parse(r.valor.toString('latin1'))) <= 8);
});

test('serializar: una entrada que no es objeto da ESQUEMA sin lanzar', () => {
  for (const x of [undefined, null, 5, 'texto']) assert.deepEqual({ ...serializar(x) }, { ok: false, codigo: 'ESQUEMA' });
});
