// S5: LISTA, FORMATO y RANGO por campo (tabla de ESPECIFICACION §4.2), con enteros por lexema.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validarFoto } from '../../sitio/esquema/validar.mjs';
import { LISTAS } from '../../sitio/esquema/esquema.mjs';
import { conCambios, conCrudo, produccion } from './apoyo.mjs';

const un = (ruta, valor) => conCambios([[ruta, valor]]);
const rechaza = (texto, codigo, etiqueta) =>
  assert.deepEqual(validarFoto(texto), { ok: false, codigo }, etiqueta);
const pasa = (texto, etiqueta) => assert.equal(validarFoto(texto).ok, true, etiqueta);
/** Para campos de evento, cuyo valor completo lo decide CONDICION (S6): no es error de campo. */
const noEsDeCampo = (texto, etiqueta) => {
  const r = validarFoto(texto);
  assert.ok(r.ok || r.codigo === 'CONDICION', `${etiqueta}: ${r.codigo}`);
};

const CAB = (c) => ['cabecera', c];
const ROLES = LISTAS.rol;

test('campos: estado_general acepta sus 3 valores; "nominal", "OK" y vacío -> LISTA; 0 -> TIPO', () => {
  for (const v of LISTAS.estado_general) pasa(un(CAB('estado_general'), v), v);
  for (const v of ['nominal', 'OK', '', 'NOMINAL ', 'FALLA2']) rechaza(un(CAB('estado_general'), v), 'LISTA', v);
  rechaza(un(CAB('estado_general'), 0), 'TIPO');
});

test('campos: odin_pendientes acepta "0", "1_9", "10_MAS"; "5", "00", "10_mas" -> LISTA', () => {
  for (const v of LISTAS.tramo_pendientes) {
    pasa(conCambios([[CAB('odin_pendientes'), v], [CAB('odin_sincronizado'), false]]), v);
  }
  for (const v of ['5', '00', '1', '10_mas', '', '1_9 ']) rechaza(un(CAB('odin_pendientes'), v), 'LISTA', v);
  rechaza(un(CAB('odin_pendientes'), 0), 'TIPO');
});

test('campos: odin_sincronizado solo booleano', () => {
  pasa(un(CAB('odin_sincronizado'), false));
  for (const v of [1, 0, 'true', 'false', null]) rechaza(un(CAB('odin_sincronizado'), v), 'TIPO');
});

test('campos: odin_ultima_sync acepta 00:00, 23:59 y null; 24:00, 10:07:00, 9:40 -> FORMATO; 1007 -> TIPO', () => {
  for (const v of ['00:00', '23:59', null]) pasa(un(CAB('odin_ultima_sync'), v), String(v));
  for (const v of ['24:00', '23:60', '10:07:00', '9:40', '', ' 10:07', '10:07 ', '10-07', 'ab:cd']) {
    rechaza(un(CAB('odin_ultima_sync'), v), 'FORMATO', v);
  }
  rechaza(un(CAB('odin_ultima_sync'), 1007), 'TIPO');
});

test('campos: generada con formato roto o fecha imposible -> FORMATO; null -> TIPO', () => {
  const malas = ['2026-12-17T10:20Z', '2026-12-17T10:20-04:00', '2026-12-17T10:20:30-05:00',
    '2026-12-17T10:20', '2027-02-29T10:20-05:00', '2026-04-31T10:20-05:00', '2026-13-01T10:20-05:00',
    '2026-12-17t10:20-05:00', '2026-12-17 10:20-05:00', '', 'ayer'];
  for (const v of malas) rechaza(un(['generada'], v), 'FORMATO', v);
  pasa(un(['generada'], '2028-02-29T00:00-05:00'));
  rechaza(un(['generada'], null), 'TIPO');
});

test('campos: bandeja_abiertos 0 y 99 pasan; 100, -1, -0, 1000 y cifras de más -> RANGO', () => {
  for (const v of [0, 99, 3]) pasa(un(CAB('bandeja_abiertos'), v), String(v));
  for (const v of ['100', '-1', '-0', '1000', '99999999999999999999', '-5']) {
    rechaza(conCrudo(CAB('bandeja_abiertos'), v), 'RANGO', v);
  }
});

test('campos: enteros con punto o exponente -> TIPO (3.0, 1e1, 1E1, 3.5, 1e0)', () => {
  for (const v of ['3.0', '1e1', '1E1', '3.5', '1e0', '3e+0', '0.0', '-3.0']) {
    rechaza(conCrudo(CAB('bandeja_abiertos'), v), 'TIPO', v);
    rechaza(conCrudo(['nodos', 'github', 'commits_hoy'], v), 'TIPO', v);
    rechaza(conCrudo(['eventos', 1, 'cantidad'], v), 'TIPO', v);
  }
  for (const v of ['"3"', 'true', 'null', '[]', '{}']) {
    rechaza(conCrudo(CAB('bandeja_abiertos'), v), 'TIPO', v);
  }
});

test('campos: nodos.<rol>.estado acepta los 5 valores en los 8 roles; "EN PAUSA" -> LISTA', () => {
  for (const rol of ROLES) {
    for (const v of LISTAS.estado_rol) pasa(un(['nodos', rol, 'estado'], v), `${rol}:${v}`);
    for (const v of ['EN PAUSA', 'activo', '', 'TRABAJANDO ']) {
      rechaza(un(['nodos', rol, 'estado'], v), 'LISTA', `${rol}:${v}`);
    }
    rechaza(un(['nodos', rol, 'estado'], 0), 'TIPO');
  }
  rechaza(un(['nodos', 'lider'], { estado: 'ACTIVO', ultima_hora: null, ultima_texto: null, hora: '10:00' }), 'CAMPO');
});

test('campos: commits_hoy 0 y 999 pasan; 1000 y -1 -> RANGO; "12" -> TIPO', () => {
  const ruta = ['nodos', 'github', 'commits_hoy'];
  for (const v of [0, 999, 12]) pasa(un(ruta, v), String(v));
  for (const v of ['1000', '-1', '-0', '123456']) rechaza(conCrudo(ruta, v), 'RANGO', v);
  rechaza(un(ruta, '12'), 'TIPO');
});

test('campos: produccion.estado acepta sus 3 valores (coherentes); "CAIDA" -> LISTA', () => {
  pasa(conCambios(produccion('SANO', 4, 4)));
  pasa(conCambios(produccion('DEGRADADO', 2, 4)));
  pasa(conCambios(produccion('CAIDO', 0, 4)));
  for (const v of ['CAIDA', 'sano', '']) {
    rechaza(un(['nodos', 'produccion', 'estado'], v), 'LISTA', v);
  }
  rechaza(un(['nodos', 'produccion', 'estado'], 'CAÍDO'), 'LISTA');
});

test('campos: arriba 0 a 9 y total 1 a 9; arriba 10 y total 0 o 10 -> RANGO', () => {
  pasa(conCambios(produccion('CAIDO', 0, 1)));
  pasa(conCambios(produccion('SANO', 9, 9)));
  pasa(conCambios(produccion('SANO', 1, 1)));
  const arriba = ['nodos', 'produccion', 'arriba'];
  const total = ['nodos', 'produccion', 'total'];
  for (const v of ['10', '-1', '-0']) rechaza(conCrudo(arriba, v), 'RANGO', `arriba ${v}`);
  for (const v of ['0', '10', '-1', '-0', '100']) rechaza(conCrudo(total, v), 'RANGO', `total ${v}`);
  rechaza(un(arriba, '4'), 'TIPO');
});

test('campos: hora de evento acepta HH:MM; 9:40, 24:00, 10:07:00 -> FORMATO; 1015 -> TIPO', () => {
  for (const v of ['00:00', '23:59', '09:40']) pasa(un(['eventos', 0, 'hora'], v), v);
  for (const v of ['9:40', '24:00', '10:07:00', '', '10:60', 'xx:xx']) {
    rechaza(un(['eventos', 0, 'hora'], v), 'FORMATO', v);
  }
  rechaza(un(['eventos', 0, 'hora'], 1015), 'TIPO');
});

test('campos: tipo, de, repo y producto con valor fuera de lista -> LISTA; para fuera de lista -> LISTA', () => {
  const malos = [['tipo', 'DEPLOY'], ['tipo', 'commit'], ['tipo', ''], ['de', 'persona_inventada'], ['de', 'Lider'],
    ['de', ''], ['repo', 'productos'], ['repo', 'Codigo'],
    ['producto', 'PI'], ['producto', 'mockups'], ['producto', '']];
  for (const [campo, v] of malos) rechaza(un(['eventos', 1, campo], v), 'LISTA', `${campo}=${v}`);
  // `para` también es una lista cerrada de nodos: el nombre visible de un destino vive en `para_nombre`.
  for (const v of ['persona_inventada', '', 'Github']) rechaza(un(['eventos', 1, 'para'], v), 'LISTA', `para=${v}`);
});

test('campos: cada valor de cada lista de evento no da error de campo', () => {
  for (const v of LISTAS.tipo_evento) noEsDeCampo(un(['eventos', 1, 'tipo'], v), v);
  for (const v of LISTAS.nodo) {
    noEsDeCampo(un(['eventos', 1, 'de'], v), `de ${v}`);
    noEsDeCampo(un(['eventos', 1, 'para'], v), `para ${v}`);
  }
  for (const v of LISTAS.repo) noEsDeCampo(un(['eventos', 1, 'repo'], v), v);
  for (const v of LISTAS.producto) noEsDeCampo(un(['eventos', 1, 'producto'], v), v);
});

test('campos: de, para, repo, producto, texto y detalle con tipo equivocado -> TIPO', () => {
  for (const campo of ['de', 'para', 'repo', 'producto', 'texto', 'detalle']) {
    for (const v of [1, true, [], {}]) rechaza(un(['eventos', 1, campo], v), 'TIPO', `${campo}=${JSON.stringify(v)}`);
  }
});

test('campos: cantidad 1 y 99 pasan; 0, 100, -1 -> RANGO; "2" -> TIPO', () => {
  const ruta = ['eventos', 1, 'cantidad'];
  for (const v of [1, 99, 2]) pasa(un(ruta, v), String(v));
  for (const v of ['0', '100', '-1', '-0', '1000']) rechaza(conCrudo(ruta, v), 'RANGO', v);
  rechaza(un(ruta, '2'), 'TIPO');
});

test('campos: gana el primer campo con error, en el orden de §4.2', () => {
  rechaza(conCambios([[CAB('estado_general'), 'x'], [CAB('bandeja_abiertos'), '1']]), 'LISTA');
  rechaza(conCambios([[CAB('bandeja_abiertos'), '1'], [CAB('odin_pendientes'), '5']]), 'TIPO');
  rechaza(conCambios([[CAB('bandeja_abiertos'), 100], [CAB('odin_pendientes'), '5']]), 'RANGO');
  rechaza(conCambios([[['generada'], 'ayer'], [CAB('estado_general'), 'x']]), 'FORMATO');
});
