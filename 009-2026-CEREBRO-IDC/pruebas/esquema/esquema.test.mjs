// S1: listas cerradas, rangos, formatos y tabla condicional de ESPECIFICACION §4.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ESQUEMA_VERSION, LISTAS, RANGOS, EVENTOS_MAX, CONDICIONAL, TEXTOS_EVENTO, TOPES, TAMANO_MAX_BYTES, esHora, esGenerada,
} from '../../sitio/esquema/esquema.mjs';

const ROLES = ['ceo_idc', 'lider', 'fabrica_pi', 'desarrollo_pi', 'fabrica_inv',
  'desarrollo_inv', 'fabrica_cerebro', 'desarrollo_cerebro'];

// Copia independiente de §4.1: si la especificación cambia, esta prueba lo dice.
const ESPERADAS = {
  nodo: ['direccion', 'ceo_idc', 'bandeja', 'lider', 'fabrica_pi', 'desarrollo_pi', 'fabrica_inv',
    'desarrollo_inv', 'fabrica_cerebro', 'desarrollo_cerebro', 'github', 'produccion',
    'google_mcp', 'vps', 'cloudflare', 'telegram', 'auditoria', 'parte_diario'],
  rol: ROLES,
  tarea: ['auditoria', 'parte_diario'],
  integracion: ['github', 'google_mcp', 'vps', 'cloudflare', 'telegram'],
  estado_integracion: ['USADA', 'SIN_USO'],
  estado_rol: ['TRABAJANDO', 'ACTIVO', 'ESPERANDO', 'EN_PAUSA', 'SIN_DATO'],
  estado_general: ['NOMINAL', 'ATENCION', 'FALLA'],
  estado_produccion: ['SANO', 'DEGRADADO', 'CAIDO'],
  tipo_evento: ['MENSAJE', 'CIERRE', 'COMMIT', 'ODIN_SYNC', 'CAIDA', 'RECUPERA', 'SESION_MSG', 'SESION', 'DESPLIEGUE', 'INTEGRACION'],
  repo: ['codigo', 'gestion', 'odin', 'cerebro'],
  producto: ['pi', 'bi', 'piweb', 'inversiones', 'cerebro'],
  tramo_pendientes: ['0', '1_9', '10_MAS'],
};

test('esquema: constante de versión es "cerebro-2"', () => {
  assert.equal(ESQUEMA_VERSION, 'cerebro-2');
});

test('esquema: las 12 listas son exactamente las de §4.1', () => {
  assert.deepEqual(Object.keys(LISTAS).sort(), Object.keys(ESPERADAS).sort());
  for (const [nombre, valores] of Object.entries(ESPERADAS)) {
    assert.deepEqual([...LISTAS[nombre]], valores, nombre);
  }
});

test('esquema: las listas están congeladas y sin repetidos, todo ASCII', () => {
  assert.ok(Object.isFrozen(LISTAS));
  for (const [nombre, valores] of Object.entries(LISTAS)) {
    assert.ok(Object.isFrozen(valores), `${nombre} congelada`);
    assert.equal(new Set(valores).size, valores.length, `${nombre} sin repetidos`);
    for (const v of valores) assert.match(v, /^[\x21-\x7e]+$/, `${nombre}:${v}`);
  }
});

test('esquema: rangos de §4.2 y tope de eventos', () => {
  assert.deepEqual({ ...RANGOS }, {
    bandeja_abiertos: [0, 99], commits_hoy: [0, 999], arriba: [0, 9], total: [1, 9], cantidad: [1, 99],
  });
  assert.ok(Object.isFrozen(RANGOS));
  for (const par of Object.values(RANGOS)) assert.ok(Object.isFrozen(par));
  assert.equal(EVENTOS_MAX, 200);
});

test('esHora: acepta 00:00, 12:30 y 23:59', () => {
  for (const h of ['00:00', '12:30', '23:59', '10:07']) assert.equal(esHora(h), true, h);
});

test('esHora: rechaza 24:00, 23:60, 9:40, 09:4, espacios, segundos, no texto y salto de línea', () => {
  const malas = ['24:00', '23:60', '9:40', '09:4', ' 09:40', '09:40 ', '10:07:00', '1007', '',
    '09:40\n', '０９:４０', '09-40', 'ab:cd'];
  for (const h of malas) assert.equal(esHora(h), false, JSON.stringify(h));
  for (const h of [null, undefined, 940, true, {}, []]) assert.equal(esHora(h), false);
});

test('esGenerada: acepta la de FORMA §10, el 29 de febrero bisiesto y los bordes', () => {
  for (const g of ['2026-12-17T10:20-05:00', '2028-02-29T00:00-05:00', '2000-02-29T23:59-05:00',
    '2026-01-31T12:00-05:00', '2026-04-30T12:00-05:00']) assert.equal(esGenerada(g), true, g);
});

test('esGenerada: rechaza fechas imposibles, zonas distintas y formas cercanas', () => {
  const malas = ['2027-02-29T10:20-05:00', '2026-02-30T10:20-05:00', '2026-04-31T10:20-05:00',
    '2100-02-29T10:20-05:00', '2026-13-01T10:20-05:00', '2026-00-10T10:20-05:00',
    '2026-12-00T10:20-05:00', '2026-12-32T10:20-05:00', '2026-12-17T24:00-05:00',
    '2026-12-17T10:60-05:00', '2026-12-17T10:20Z', '2026-12-17T10:20-04:00',
    '2026-12-17T10:20:30-05:00', '2026-12-17T10:20', '2026-12-17t10:20-05:00',
    '2026-12-17T10:20-05:00\n', ' 2026-12-17T10:20-05:00', '２０２６-12-17T10:20-05:00', ''];
  for (const g of malas) assert.equal(esGenerada(g), false, JSON.stringify(g));
  for (const g of [null, undefined, 20261217, {}]) assert.equal(esGenerada(g), false);
});

test('CONDICIONAL: ocho tipos, congelado, con la tabla de §4.2', () => {
  assert.deepEqual(Object.keys(CONDICIONAL).sort(), [...ESPERADAS.tipo_evento].sort());
  assert.ok(Object.isFrozen(CONDICIONAL));
  const DEV = ['desarrollo_pi', 'desarrollo_inv', 'desarrollo_cerebro'];
  const caso = (tipo, esperado) => {
    const regla = CONDICIONAL[tipo];
    assert.deepEqual(Object.keys(regla).sort(), ['cantidad', 'de', 'para', 'producto', 'repo'], tipo);
    assert.deepEqual(JSON.parse(JSON.stringify(regla)), esperado, tipo);
    assert.ok(Object.isFrozen(regla) && Object.isFrozen(regla.de) && Object.isFrozen(regla.de.valores), tipo);
  };
  const msg = {
    de: { valores: ROLES, nulo: true }, para: { valores: ROLES, nulo: false },
    repo: { valores: [], nulo: true }, producto: { valores: [], nulo: true }, cantidad: { nulo: true },
  };
  caso('MENSAJE', msg);
  caso('CIERRE', msg);
  caso('COMMIT', {
    de: { valores: DEV, nulo: true }, para: { valores: ['github'], nulo: false },
    repo: { valores: ['codigo', 'gestion', 'odin'], nulo: false }, producto: { valores: ESPERADAS.producto, nulo: true },
    cantidad: { nulo: false },
  });
  caso('ODIN_SYNC', {
    de: { valores: ['bandeja'], nulo: false }, para: { valores: ['github'], nulo: false },
    repo: { valores: [], nulo: true }, producto: { valores: [], nulo: true }, cantidad: { nulo: true },
  });
  for (const tipo of ['CAIDA', 'RECUPERA']) {
    caso(tipo, {
      de: { valores: [], nulo: true }, para: { valores: ['produccion'], nulo: false },
      repo: { valores: [], nulo: true }, producto: { valores: ESPERADAS.producto, nulo: false },
      cantidad: { nulo: true },
    });
  }
  caso('SESION_MSG', {
    de: { valores: ROLES, nulo: true }, para: { valores: ROLES, nulo: true },
    repo: { valores: [], nulo: true }, producto: { valores: [], nulo: true }, cantidad: { nulo: true },
  });
  caso('SESION', {
    de: { valores: [...ROLES, 'auditoria', 'parte_diario'], nulo: false }, para: { valores: [], nulo: true },
    repo: { valores: [], nulo: true }, producto: { valores: [], nulo: true }, cantidad: { nulo: true },
  });
  caso('INTEGRACION', {
    de: { valores: [...ROLES, 'auditoria', 'parte_diario'], nulo: false },
    para: { valores: ['github', 'google_mcp', 'vps', 'cloudflare', 'telegram'], nulo: false },
    repo: { valores: [], nulo: true }, producto: { valores: ESPERADAS.producto, nulo: true }, cantidad: { nulo: true },
  });
  caso('DESPLIEGUE', {
    de: { valores: [], nulo: true }, para: { valores: [], nulo: true },
    repo: { valores: ['cerebro'], nulo: false }, producto: { valores: ['cerebro'], nulo: false }, cantidad: { nulo: true },
  });
});

test('TEXTOS_EVENTO: qué tipos llevan texto y detalle', () => {
  assert.ok(Object.isFrozen(TEXTOS_EVENTO));
  assert.deepEqual(Object.keys(TEXTOS_EVENTO).sort(), [...ESPERADAS.tipo_evento].sort());
  assert.deepEqual(JSON.parse(JSON.stringify(TEXTOS_EVENTO)), {
    MENSAJE: { texto: 'opcional', detalle: 'opcional' }, CIERRE: { texto: 'opcional', detalle: 'opcional' },
    COMMIT: { texto: 'opcional', detalle: 'opcional' }, ODIN_SYNC: { texto: 'no', detalle: 'no' },
    CAIDA: { texto: 'no', detalle: 'no' }, RECUPERA: { texto: 'no', detalle: 'no' },
    SESION_MSG: { texto: 'requerido', detalle: 'opcional', para_nombre: 'requerido' }, SESION: { texto: 'requerido', detalle: 'no' },
    DESPLIEGUE: { texto: 'requerido', detalle: 'no', patron: {} },
    INTEGRACION: { texto: 'no', detalle: 'opcional', detalleSinTexto: true, herramienta: 'requerido', objetivo: 'opcional' },
  });
});

test('topes: 300 para títulos y asuntos, 4000 para mensajes y cuerpos, 99 ítems, 1 MiB', () => {
  assert.deepEqual({ ...TOPES }, { titulo: 300, texto: 4000, fecha: 40, bandeja: 99, nombre: 80 });
  assert.ok(Object.isFrozen(TOPES));
  assert.equal(TAMANO_MAX_BYTES, 1024 * 1024);
});
