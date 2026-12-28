import test from 'node:test';
import assert from 'node:assert/strict';
import { OPCIONES, SALIDAS, DESTINO, salidaCaida, leerConfig } from '../../recolector/config.mjs';
import { nombreDuenoValido } from '../../recolector/nombre-dueno.mjs';
import { LISTAS } from '../../sitio/esquema/esquema.mjs';
import { LISTAS_MONITOR } from '../../sitio/esquema/monitor-esquema.mjs';

const CLAVES = {
  '--odin': 'odin', '--bandeja': 'bandeja', '--sesiones-log': 'sesionesLog', '--proyectos': 'proyectos',
  '--vigia': 'vigia', '--repo-codigo': 'repoCodigo', '--repo-gestion': 'repoGestion', '--estado': 'estado',
  '--entrega': 'entrega',
  '--ejecutables': 'ejecutables', '--plist-web': 'plistWeb',
};
const completo = () => Object.keys(CLAVES).flatMap((o) => [o, `/ruta/inventada${o}`]);
const FALLA = { ok: false, codigo: 'CONFIG' };

test('config: las opciones son la lista cerrada de once', () => {
  assert.deepEqual([...OPCIONES].sort(), Object.keys(CLAVES).sort());
});

test('config: con las once opciones devuelve las once rutas con su nombre', () => {
  const r = leerConfig(completo());
  assert.equal(r.ok, true);
  assert.deepEqual(Object.keys(r.valor).filter((k) => k !== 'integracionDetalle' && k !== 'dominioPropio' && k !== 'marcaDecide' && k !== 'nombreDueno' && k !== 'salud008').sort(), Object.values(CLAVES).sort());
  for (const [opcion, clave] of Object.entries(CLAVES)) assert.equal(r.valor[clave], `/ruta/inventada${opcion}`);
  assert.ok(Object.isFrozen(r));
  assert.ok(Object.isFrozen(r.valor));
});

test('config: el orden de las opciones no importa', () => {
  const pares = Object.keys(CLAVES).map((o) => [o, `/r${o}`]).reverse();
  assert.equal(leerConfig(pares.flat()).ok, true);
});

test('config: una opcion faltante, desconocida o repetida es CONFIG', () => {
  const base = completo();
  for (const o of Object.keys(CLAVES)) {
    const i = base.indexOf(o);
    assert.deepEqual({ ...leerConfig([...base.slice(0, i), ...base.slice(i + 2)]) }, FALLA, `falta ${o}`);
  }
  assert.deepEqual({ ...leerConfig([...base, '--otra', '/x']) }, FALLA);
  assert.deepEqual({ ...leerConfig([...base, '--odin', '/otra']) }, FALLA);
  assert.deepEqual({ ...leerConfig([...base, '--help']) }, FALLA);
});

test('config: valores que no son una ruta absoluta limpia son CONFIG', () => {
  const con = (opcion, valor) => completo().map((x, i, a) => (a[i - 1] === opcion ? valor : x));
  for (const malo of ['relativa', '', '--estado', 'a\0b', '/a/../b', '~/x', '/x\n']) {
    assert.deepEqual({ ...leerConfig(con('--vigia', malo)) }, FALLA, JSON.stringify(malo));
  }
});

test('config: sin valor al final, formato --opcion=valor o entradas que no son lista dan CONFIG', () => {
  assert.deepEqual({ ...leerConfig([...completo(), '--estado']) }, FALLA);
  assert.deepEqual({ ...leerConfig(completo().map((x) => (x === '--odin' ? '--odin=/x' : x))) }, FALLA);
  for (const x of [undefined, null, 'texto', 5, {}, [], [1, 2], [null]]) assert.deepEqual({ ...leerConfig(x) }, FALLA);
});

test('config: el error no lleva el valor recibido', () => {
  const r = leerConfig(['--odin', 'secreto-777']);
  assert.equal(JSON.stringify(r).includes('secreto'), false);
});

test('salidas: valores distintos, entre 20 y 64, y la caida de cada paso es 60 mas el paso', () => {
  const valores = Object.values(SALIDAS);
  assert.equal(new Set(valores).size, valores.length);
  for (const v of valores) assert.ok(v >= 20 && v <= 64, String(v));
  assert.deepEqual([1, 2, 4].map(salidaCaida), [61, 62, 64]);
  assert.equal(SALIDAS.CONFIG, 20);
  assert.equal(SALIDAS.ESQUEMA_RECHAZA, 31);
  assert.equal(SALIDAS.DETECTOR_VIVO, undefined);
  assert.equal(SALIDAS.DETECTOR_R2F, undefined);
  assert.equal(SALIDAS.RELOJ, 28);
});

test('salidas: la tabla DESTINO da el paso y el codigo de cada salida', () => {
  const esperado = {
    [SALIDAS.BANDEJA]: [1, 'FUENTE'], [SALIDAS.HISTORIAL]: [1, 'FUENTE'], [SALIDAS.ODIN]: [1, 'FUENTE'], [SALIDAS.SESIONES]: [1, 'FUENTE'],
    [SALIDAS.VIGIA]: [1, 'FUENTE'], [SALIDAS.COMMITS]: [1, 'FUENTE'], [SALIDAS.ESTADO]: [1, 'FUENTE'], [SALIDAS.RELOJ]: [1, 'FUENTE'],
    [SALIDAS.ESQUEMA_RECHAZA]: [2, 'ESQUEMA'], [SALIDAS.ESQUEMA_FALLA]: [2, 'ESQUEMA'],
    [SALIDAS.ENTREGA]: [4, 'ENTREGA'], [SALIDAS.ESTADO_GUARDAR]: [4, 'ENTREGA'],
    61: [1, 'CAIDA'], 62: [2, 'CAIDA'], 64: [4, 'CAIDA'],
  };
  const obtenido = Object.fromEntries(Object.entries(DESTINO).map(([k, v]) => [k, [v.paso, v.codigo]]));
  assert.deepEqual(obtenido, Object.fromEntries(Object.entries(esperado).map(([k, v]) => [k, v])));
  assert.equal(DESTINO[SALIDAS.CONFIG], undefined);
});

test('config: --estado y --entrega deben ser distintas y ninguna dentro de la otra', () => {
  const con = (estado, entrega) => completo().map((v, i, a) => (a[i - 1] === '--estado' ? estado : a[i - 1] === '--entrega' ? entrega : v));
  assert.equal(leerConfig(con('/x/a', '/x/b')).ok, true);
  assert.equal(leerConfig(con('/x/a', '/x/ab')).ok, true, 'prefijo de texto no es anidamiento');
  for (const [estado, entrega] of [
    ['/x/a', '/x/a'], ['/x/a', '/x/a/'], ['/x/a/', '/x/a'], ['/x/a', '/x/a/b'], ['/x/a/b', '/x/a'], ['/x/a/b/', '/x/a'],
  ]) {
    assert.deepEqual({ ...leerConfig(con(estado, entrega)) }, FALLA, `${estado} ${entrega}`);
  }
});

test('config: las opciones de los detectores ya no existen (CONFIG si llegan)', () => {
  for (const [o, v] of [['--python', '/x/python'], ['--detector-vivo', '/x/v'], ['--detector-r2f', '/x/r']]) {
    assert.deepEqual({ ...leerConfig([...completo(), o, v]) }, FALLA, o);
  }
  assert.equal(OPCIONES.some((o) => /python|detector/.test(o)), false);
});

test('config: --integracion-detalle es opcional, vale si o no y por omision es no (false)', () => {
  assert.equal(leerConfig(completo()).valor.integracionDetalle, false);
  assert.equal(leerConfig([...completo(), '--integracion-detalle', 'no']).valor.integracionDetalle, false);
  assert.equal(leerConfig([...completo(), '--integracion-detalle', 'si']).valor.integracionDetalle, true);
  assert.equal(OPCIONES.includes('--integracion-detalle'), false, 'no es obligatoria');
});

test('config: --integracion-detalle con otro valor, sin valor o repetida es CONFIG', () => {
  for (const malo of ['SI', 'true', '1', '', '/ruta', 'si ']) {
    assert.deepEqual({ ...leerConfig([...completo(), '--integracion-detalle', malo]) }, FALLA, JSON.stringify(malo));
  }
  assert.deepEqual({ ...leerConfig([...completo(), '--integracion-detalle']) }, FALLA);
  assert.deepEqual({ ...leerConfig([...completo(), '--integracion-detalle', 'si', '--integracion-detalle', 'no']) }, FALLA);
});

// --marca-decide <literal>: opcion propia (fuera de las once obligatorias), una sola vez, validada; el literal es inventado.
const MARCA = '\u00b7 DECIDE Junta Ficticia';

test('config: --marca-decide no es obligatoria y sin ella config.marcaDecide es null', () => {
  assert.equal(OPCIONES.includes('--marca-decide'), false);
  const r = leerConfig(completo());
  assert.equal(r.ok, true);
  assert.equal(r.valor.marcaDecide, null);
});

test('config: --marca-decide valida queda en config.marcaDecide, en cualquier posicion', () => {
  assert.equal(leerConfig([...completo(), '--marca-decide', MARCA]).valor.marcaDecide, MARCA);
  assert.equal(leerConfig(['--marca-decide', MARCA, ...completo()]).valor.marcaDecide, MARCA);
  assert.equal(leerConfig([...completo(), '--marca-decide', 'a'.repeat(6)]).ok, true, '6 unidades');
  assert.equal(leerConfig([...completo(), '--marca-decide', 'abcd\u00b7\u00b7']).ok, true, '4 letras, el minimo');
  assert.equal(leerConfig([...completo(), '--marca-decide', 'a'.repeat(64)]).ok, true, '64 unidades');
  assert.equal(leerConfig([...completo(), '--marca-decide', 'DECIDE\u00a0Junta']).ok, true, 'un espacio no ASCII dentro');
});

test('config: --marca-decide invalida es CONFIG', () => {
  const malos = [
    '', 'a'.repeat(5), 'a'.repeat(65), 'DECIDE \u0007 Junta', 'DECIDE\u200bJunta', 'DECIDE\tJunta', 'DECIDE\nJunta',
    ' DECIDE Junta', 'DECIDE Junta ', '\u00a0DECIDE Junta', 'DECIDE Junta\u00a0', 'DECIDE  Junta', 'DECIDE \u00a0Junta',
    '--DECIDE Junta', '--marca-decide', 'DECIDE Juntae\u0301', '\u2028DECIDE Junta', 'DECIDE\u2029Junta',
    '\u00b7 123456 \u00b7', 'DECIDE Junta\ue000', 'DECIDE Junta\ufffd', 'abc\u00b7\u00b7\u00b7\u00b7\u00b7', 'a\u00b7\u00b7\u00b7\u00b7\u00b7', undefined, null, 5,
  ];
  for (const malo of malos) assert.deepEqual({ ...leerConfig([...completo(), '--marca-decide', malo]) }, FALLA, JSON.stringify(malo));
});

test('config: --marca-decide repetida es CONFIG, aunque los dos valores sean validos e iguales', () => {
  assert.deepEqual({ ...leerConfig([...completo(), '--marca-decide', MARCA, '--marca-decide', 'DECIDE Otra Junta']) }, FALLA);
  assert.deepEqual({ ...leerConfig([...completo(), '--marca-decide', MARCA, '--marca-decide', MARCA]) }, FALLA);
});

test('config: --marca-decide sola o sin valor no reemplaza a las once obligatorias', () => {
  assert.deepEqual({ ...leerConfig(['--marca-decide', MARCA]) }, FALLA);
  assert.deepEqual({ ...leerConfig([...completo(), '--marca-decide']) }, FALLA);
});

test('config: el error de una --marca-decide invalida no lleva el valor', () => {
  const r = leerConfig([...completo(), '--marca-decide', 'DECIDE  Junta-Secreta-Ficticia']);
  assert.equal(r.ok, false);
  assert.equal(JSON.stringify(r).includes('Secreta'), false);
});

// --nombre-dueno <literal>: opcion propia (fuera de las once obligatorias), una sola vez, validada; el literal es inventado
// y no se registra en ningun lugar.
const NOMBRE = 'Zeltrion';

test('config: --nombre-dueno no es obligatoria y sin ella config.nombreDueno es null', () => {
  assert.equal(OPCIONES.includes('--nombre-dueno'), false);
  const r = leerConfig(completo());
  assert.equal(r.ok, true);
  assert.equal(Object.hasOwn(r.valor, 'nombreDueno'), true, 'la clave siempre esta');
  assert.equal(r.valor.nombreDueno, null);
});

test('config: --nombre-dueno valida queda en config.nombreDueno, en cualquier posicion', () => {
  assert.equal(leerConfig([...completo(), '--nombre-dueno', NOMBRE]).valor.nombreDueno, NOMBRE);
  assert.equal(leerConfig(['--nombre-dueno', NOMBRE, ...completo()]).valor.nombreDueno, NOMBRE);
  assert.equal(leerConfig([...completo(), '--nombre-dueno', 'Zelt']).ok, true, '4 letras, el minimo');
  assert.equal(leerConfig([...completo(), '--nombre-dueno', 'a'.repeat(64)]).ok, true, '64 unidades');
  assert.equal(leerConfig([...completo(), '--nombre-dueno', 'Zeltri\u00f3n']).ok, true, 'con tilde (NFC)');
});

test('config: --nombre-dueno invalida es CONFIG', () => {
  const malos = [
    '', 'Zel', 'a'.repeat(65), 'Zel trion', 'Zel\u00a0trion', 'Zeltrion1', '--Zeltrion', '--nombre-dueno', 'Zel-trion',
    'Zel\u200btrion', 'Zeltrion\u200b', 'Zel\ttrion', 'Zel\ntrion', ' Zeltrion', 'Zeltrion ', 'Zeltrion\ue000', 'Zeltrion\ufffd',
    'Zeltrione\u0301', 'Direccion', 'Dirk', undefined, null, 5,
  ];
  for (const malo of malos) assert.deepEqual({ ...leerConfig([...completo(), '--nombre-dueno', malo]) }, FALLA, JSON.stringify(malo));
});

test('config: --nombre-dueno repetida es CONFIG, aunque los dos valores sean validos e iguales', () => {
  assert.deepEqual({ ...leerConfig([...completo(), '--nombre-dueno', NOMBRE, '--nombre-dueno', 'Zeltrian']) }, FALLA);
  assert.deepEqual({ ...leerConfig([...completo(), '--nombre-dueno', NOMBRE, '--nombre-dueno', NOMBRE]) }, FALLA);
});

test('config: --nombre-dueno sola o sin valor no reemplaza a las once obligatorias', () => {
  assert.deepEqual({ ...leerConfig(['--nombre-dueno', NOMBRE]) }, FALLA);
  assert.deepEqual({ ...leerConfig([...completo(), '--nombre-dueno']) }, FALLA);
});

test('config: el error de una --nombre-dueno invalida no lleva el valor', () => {
  const r = leerConfig([...completo(), '--nombre-dueno', 'Zeltrion Secreto1']);
  assert.equal(r.ok, false);
  assert.equal(JSON.stringify(r).includes('Secreto'), false);
  assert.equal(JSON.stringify(r).includes('Zeltrion'), false);
});

test('config: --nombre-dueno convive con --marca-decide y su valor no cambia las otras claves', () => {
  const r = leerConfig([...completo(), '--nombre-dueno', NOMBRE, '--marca-decide', MARCA]);
  assert.equal(r.ok, true);
  assert.equal(r.valor.nombreDueno, NOMBRE);
  assert.equal(r.valor.marcaDecide, MARCA);
  assert.equal(leerConfig([...completo(), '--marca-decide', MARCA]).valor.nombreDueno, null);
});

// Autoprueba (M1c): un literal que limpiaria un valor de una lista cerrada (foto o monitor) es CONFIG, igual que uno invalido.
test('config: --nombre-dueno que es parte de un valor de una lista cerrada es CONFIG, y el error no lleva el valor', () => {
  const deLaFoto = LISTAS.estado_rol.find((v) => v.length >= 8);
  const deMonitor = LISTAS_MONITOR.etapa.find((v) => v.length >= 8);
  for (const valor of [deLaFoto, deMonitor]) {
    const literal = valor.slice(2, 8);
    assert.equal(nombreDuenoValido(literal), true, 'sin la autoprueba el literal seria valido');
    const r = leerConfig([...completo(), '--nombre-dueno', literal]);
    assert.deepEqual({ ...r }, FALLA, literal);
    assert.equal(JSON.stringify(r).toLowerCase().includes(literal.toLowerCase()), false);
  }
  assert.equal(nombreDuenoValido('ABAJANDO'), true);
  assert.deepEqual({ ...leerConfig([...completo(), '--nombre-dueno', 'ABAJANDO']) }, FALLA);
  assert.equal(leerConfig([...completo(), '--nombre-dueno', NOMBRE]).ok, true, 'un nombre inventado que no esta en ninguna lista pasa');
});
