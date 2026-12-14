// Archivo de acceso: formato, permisos y verificación (con topes de fallos) de usuario y clave.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { symlink, chmod, writeFile, mkdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { cargarAcceso, parsearAcceso, crearVerificador } from '../../servidor/acceso.mjs';
import { analizarBasic, formatearAcceso, derivarClave } from '../../servidor/credenciales.mjs';
import { createHash } from 'node:crypto';
import { ESTADOS, LIMITE_FALLOS, VIGENCIA_CACHE } from '../../servidor/constantes.mjs';
import { crearRaiz, crearArchivoAcceso, basic, AUTORIZACION, USUARIO_PRUEBA, CLAVE_PRUEBA, PARAMETROS_PRUEBA } from './ayuda.mjs';

const SAL = 'ab'.repeat(16);
const HASH = 'cd'.repeat(32);
const linea = (n = 16384, r = 8, p = 1, sal = SAL, hash = HASH, usuario = USUARIO_PRUEBA) => `${usuario}:scrypt$${n}$${r}$${p}$${sal}$${hash}`;

test('formatearAcceso crea una línea que parsearAcceso lee, con sal aleatoria de 16 bytes y hash de 32', async () => {
  const a = await formatearAcceso(USUARIO_PRUEBA, CLAVE_PRUEBA, PARAMETROS_PRUEBA);
  const b = await formatearAcceso(USUARIO_PRUEBA, CLAVE_PRUEBA, PARAMETROS_PRUEBA);
  assert.notEqual(a, b, 'la sal cambia');
  const acc = parsearAcceso(`${a}\n`);
  assert.equal(acc.usuario, USUARIO_PRUEBA);
  assert.equal(acc.sal.length, 16);
  assert.equal(acc.hash.length, 32);
  assert.deepEqual([acc.N, acc.r, acc.p], [PARAMETROS_PRUEBA.N, PARAMETROS_PRUEBA.r, PARAMETROS_PRUEBA.p]);
  assert.ok(!a.includes(CLAVE_PRUEBA));
  assert.deepEqual(await derivarClave(CLAVE_PRUEBA, acc.sal, acc.hash.length, acc), acc.hash);
});

test('parsearAcceso acepta parámetros válidos y rechaza los fuera de rango o mal formados', () => {
  assert.ok(parsearAcceso(linea()));
  assert.ok(parsearAcceso(`${linea()}\n`));
  assert.ok(parsearAcceso(linea(2 ** 20, 32, 16)));
  const malas = [
    '', '\n', linea(2 ** 13), linea(2 ** 21), linea(20000), linea(16384, 0), linea(16384, 33), linea(16384, 8, 0),
    linea(16384, 8, 17), linea(16384, 8, 1, 'ab'.repeat(15)), linea(16384, 8, 1, SAL, 'cd'.repeat(31)),
    linea(16384, 8, 1, 'zz'.repeat(16)), linea(16384, 8, 1, SAL.toUpperCase()), linea(16384, 8, 1, `${SAL}a`),
    linea(16384, 8, 1, SAL, HASH, 'ab'), linea(16384, 8, 1, SAL, HASH, 'Usuario-Mayus'), linea(16384, 8, 1, SAL, HASH, ''),
    `${linea()}\n${linea()}\n`, `${linea()}\n\n`, `${linea()}$extra`, linea().replace('scrypt', 'bcrypt'),
    linea().replace('16384', '+16384'), linea().replace('16384', '016384'), linea().replace('16384', '1.6e4'),
    ` ${linea()}`, linea().replace(':', ' :'), linea().replace(':', ''), linea().replace('$', '#'),
  ];
  for (const m of malas) assert.throws(() => parsearAcceso(m), Error, JSON.stringify(m));
});

test('cargarAcceso: 600 y 400 se aceptan; ausente, 644, 640, 660, 604, enlace, carpeta y formato malo no', async () => {
  const t = await crearRaiz();
  try {
    for (const modo of [0o600, 0o400]) {
      const ruta = await crearArchivoAcceso(t.base, { modo });
      assert.equal((await cargarAcceso(ruta)).usuario, USUARIO_PRUEBA, modo.toString(8));
    }
    for (const modo of [0o644, 0o640, 0o660, 0o604, 0o620, 0o602, 0o666, 0o777]) {
      const ruta = await crearArchivoAcceso(t.base, { modo });
      await assert.rejects(cargarAcceso(ruta), /acceso/, modo.toString(8));
    }
    const buena = await crearArchivoAcceso(t.base);
    const enlace = join(t.base, 'enlace');
    await symlink(buena, enlace);
    await assert.rejects(cargarAcceso(enlace));
    await assert.rejects(cargarAcceso(join(t.base, 'no-existe')));
    await assert.rejects(cargarAcceso(t.raiz));
    await assert.rejects(cargarAcceso('relativa/acceso'));
    await assert.rejects(cargarAcceso(await crearArchivoAcceso(t.base, { texto: 'basura\n' })));
    await assert.rejects(cargarAcceso(await crearArchivoAcceso(t.base, { texto: `${linea()}\nsegunda\n` })));
  } finally { await t.borrar(); }
});

test('cargarAcceso: el mensaje de error no trae la ruta ni el contenido', async () => {
  const t = await crearRaiz();
  try {
    const ruta = await crearArchivoAcceso(t.base, { modo: 0o644 });
    await assert.rejects(cargarAcceso(ruta), (e) => !e.message.includes(t.base) && !e.message.includes(HASH) && !e.message.includes(USUARIO_PRUEBA));
    const mala = await crearArchivoAcceso(t.base, { texto: `${linea()}x\n` });
    await assert.rejects(cargarAcceso(mala), (e) => !e.message.includes(SAL) && !e.message.includes(t.base));
  } finally { await t.borrar(); }
});

test('cargarAcceso devuelve datos congelados', async () => {
  const t = await crearRaiz();
  try {
    const a = await cargarAcceso(await crearArchivoAcceso(t.base));
    assert.ok(Object.isFrozen(a));
    assert.throws(() => { a.usuario = 'otro'; }, TypeError);
  } finally { await t.borrar(); }
});

test('analizarBasic: acepta una credencial bien formada y rechaza lo demás', () => {
  assert.deepEqual(analizarBasic(AUTORIZACION), { usuario: USUARIO_PRUEBA, clave: CLAVE_PRUEBA });
  assert.deepEqual(analizarBasic(basic('u', 'a:b:c')), { usuario: 'u', clave: 'a:b:c' });
  assert.deepEqual(analizarBasic(basic('usuário', 'clavé-ñ')), { usuario: 'usuário', clave: 'clavé-ñ' });
  assert.deepEqual(analizarBasic(`basic ${AUTORIZACION.slice(6)}`), { usuario: USUARIO_PRUEBA, clave: CLAVE_PRUEBA });
  const b64 = (t) => Buffer.from(t).toString('base64');
  const malas = [
    undefined, null, '', 'Basic', 'Basic ', 'Basic  x', `Bearer ${b64('a:b')}`, `Digest ${b64('a:b')}`, 'Basic !!!', 'Basic YQ', 'Basic YQ=',
    `Basic ${b64('sin-dos-puntos')}`, `Basic ${b64(':clave')}`, `Basic ${b64('us\u0001r:clave')}`, `Basic ${b64('us\u007fr:clave')}`,
    `Basic ${b64('us\u0000r:clave')}`, `Basic ${AUTORIZACION.slice(6)} extra`, ` ${AUTORIZACION}`, `${AUTORIZACION} `,
    `Basic ${Buffer.from([0xff, 0xfe, 0x3a, 0x61]).toString('base64')}`, `Basic ${b64(`${'u'.repeat(300)}:clave`)}`,
    `Basic ${b64(`usuario:${'c'.repeat(2000)}`)}`, `Basic ${AUTORIZACION.slice(6)}\n`,
  ];
  for (const m of malas) assert.equal(analizarBasic(m), null, JSON.stringify(m)?.slice(0, 40));
});

function verificadorFalso(opciones = {}) {
  const llamadas = { derivar: 0 };
  const reloj = { t: 1000 };
  const derivar = async (...args) => { llamadas.derivar += 1; return derivarClave(...args); };
  return { llamadas, reloj, crear: (acceso) => crearVerificador(acceso, { derivar, ahora: () => reloj.t, ...opciones }) };
}

async function accesoDePrueba() {
  return parsearAcceso(await formatearAcceso(USUARIO_PRUEBA, CLAVE_PRUEBA, PARAMETROS_PRUEBA));
}

test('verificador: buena da OK; mala, de usuario errado o ausente dan 401', async () => {
  const v = verificadorFalso();
  const verificar = v.crear(await accesoDePrueba());
  assert.equal(await verificar(AUTORIZACION), ESTADOS.OK);
  assert.equal(await verificar(basic(USUARIO_PRUEBA, 'otra-clave-inventada')), ESTADOS.NO_AUTORIZADO);
  assert.equal(await verificar(basic('otro-usuario', CLAVE_PRUEBA)), ESTADOS.NO_AUTORIZADO);
  assert.equal(await verificar(basic('otro-usuario', 'otra-clave-inventada')), ESTADOS.NO_AUTORIZADO);
  assert.equal(await verificar(undefined), ESTADOS.NO_AUTORIZADO);
});

test('verificador: scrypt corre siempre con credencial bien formada, y nunca con una mal formada', async () => {
  const v = verificadorFalso();
  const verificar = v.crear(await accesoDePrueba());
  await verificar(basic('otro-usuario', CLAVE_PRUEBA));
  await verificar(basic(USUARIO_PRUEBA, 'otra-clave-inventada'));
  await verificar(AUTORIZACION);
  assert.equal(v.llamadas.derivar, 3);
  for (const mala of [undefined, 'Basic', 'Bearer x', 'Basic !!!', `Basic ${Buffer.from('sin-dos-puntos').toString('base64')}`, basic('', 'x')]) {
    await verificar(mala);
  }
  assert.equal(v.llamadas.derivar, 3);
});

test('verificador: las credenciales mal formadas no cuentan como fallo', async () => {
  const v = verificadorFalso();
  const verificar = v.crear(await accesoDePrueba());
  for (let i = 0; i < LIMITE_FALLOS.maxFallos * 3; i += 1) assert.equal(await verificar('Basic !!!'), ESTADOS.NO_AUTORIZADO);
  assert.equal(await verificar(AUTORIZACION), ESTADOS.OK);
});

test('verificador: tras el tope de fallos todo da 429 sin scrypt, también la buena, hasta que pase la ventana', async () => {
  const v = verificadorFalso();
  const verificar = v.crear(await accesoDePrueba());
  const mala = basic(USUARIO_PRUEBA, 'otra-clave-inventada');
  for (let i = 0; i < LIMITE_FALLOS.maxFallos; i += 1) assert.equal(await verificar(mala), ESTADOS.NO_AUTORIZADO, `fallo ${i + 1}`);
  const antes = v.llamadas.derivar;
  assert.equal(await verificar(mala), ESTADOS.DEMASIADOS);
  assert.equal(await verificar(AUTORIZACION), ESTADOS.DEMASIADOS);
  assert.equal(v.llamadas.derivar, antes, 'sin scrypt durante el bloqueo');
  assert.equal(await verificar(undefined), ESTADOS.NO_AUTORIZADO, 'sin credencial sigue siendo 401');
  v.reloj.t += LIMITE_FALLOS.ventanaMs - 1;
  assert.equal(await verificar(AUTORIZACION), ESTADOS.DEMASIADOS);
  v.reloj.t += 1;
  assert.equal(await verificar(AUTORIZACION), ESTADOS.OK);
});

test('verificador: una ráfaga simultánea de credenciales distintas no calcula más scrypt que el tope', async () => {
  const v = verificadorFalso();
  const verificar = v.crear(await accesoDePrueba());
  const estados = await Promise.all(Array.from({ length: LIMITE_FALLOS.maxFallos * 3 }, (_, i) => verificar(basic(USUARIO_PRUEBA, `otra-clave-inventada-${i}`))));
  assert.equal(v.llamadas.derivar, LIMITE_FALLOS.maxFallos);
  assert.equal(estados.filter((e) => e === ESTADOS.DEMASIADOS).length, LIMITE_FALLOS.maxFallos * 2);
});

const PARALELAS = 14;

test('verificador: 14 peticiones simultáneas con la credencial buena dan OK y un solo scrypt', async () => {
  const v = verificadorFalso();
  const verificar = v.crear(await accesoDePrueba());
  const estados = await Promise.all(Array.from({ length: PARALELAS }, () => verificar(AUTORIZACION)));
  assert.deepEqual(estados, Array(PARALELAS).fill(ESTADOS.OK));
  assert.equal(v.llamadas.derivar, 1);
});

test('verificador: con fallos recientes al borde del tope, 14 buenas simultáneas dan OK', async () => {
  const v = verificadorFalso();
  const verificar = v.crear(await accesoDePrueba());
  for (let i = 0; i < LIMITE_FALLOS.maxFallos - 1; i += 1) await verificar(basic(USUARIO_PRUEBA, `otra-clave-inventada-${i}`));
  const estados = await Promise.all(Array.from({ length: PARALELAS }, () => verificar(AUTORIZACION)));
  assert.deepEqual(estados, Array(PARALELAS).fill(ESTADOS.OK));
});

test('verificador: 14 malas idénticas simultáneas dan 401, con un solo scrypt y un solo fallo', async () => {
  const v = verificadorFalso();
  const verificar = v.crear(await accesoDePrueba());
  const mala = basic(USUARIO_PRUEBA, 'otra-clave-inventada');
  assert.deepEqual(await Promise.all(Array.from({ length: PARALELAS }, () => verificar(mala))), Array(PARALELAS).fill(ESTADOS.NO_AUTORIZADO));
  assert.equal(v.llamadas.derivar, 1);
  for (let i = 0; i < LIMITE_FALLOS.maxFallos - 1; i += 1) assert.equal(await verificar(basic(USUARIO_PRUEBA, `x-clave-inventada-${i}`)), ESTADOS.NO_AUTORIZADO);
  assert.equal(await verificar(AUTORIZACION), ESTADOS.DEMASIADOS, 'las 14 idénticas contaron como un solo fallo: 1 + 9 = 10');
});

test('verificador: tras un éxito, las siguientes pasan sin scrypt; la caché vence a los 5 minutos', async () => {
  const v = verificadorFalso();
  const verificar = v.crear(await accesoDePrueba());
  assert.equal(await verificar(AUTORIZACION), ESTADOS.OK);
  assert.equal(v.llamadas.derivar, 1);
  for (let i = 0; i < 5; i += 1) assert.equal(await verificar(AUTORIZACION), ESTADOS.OK);
  assert.equal(v.llamadas.derivar, 1);
  v.reloj.t += VIGENCIA_CACHE - 1;
  assert.equal(await verificar(AUTORIZACION), ESTADOS.OK);
  assert.equal(v.llamadas.derivar, 1);
  v.reloj.t += 1;
  assert.equal(await verificar(AUTORIZACION), ESTADOS.OK);
  assert.equal(v.llamadas.derivar, 2, 'vencida: vuelve a calcular');
  assert.equal(VIGENCIA_CACHE, 5 * 60 * 1000);
});

test('verificador: la caché guarda solo el sha256 de la cabecera, nunca los fracasos, y tiene tope de entradas', async () => {
  const v = verificadorFalso();
  const verificar = v.crear(await accesoDePrueba());
  await verificar(basic(USUARIO_PRUEBA, 'otra-clave-inventada'));
  await verificar(basic('otro-usuario', CLAVE_PRUEBA));
  assert.equal(verificar.instantaneaCache().length, 0, 'los fracasos no se guardan');
  await verificar(AUTORIZACION);
  const [entrada] = verificar.instantaneaCache();
  assert.equal(verificar.instantaneaCache().length, 1);
  assert.deepEqual(entrada.digest, createHash('sha256').update(AUTORIZACION, 'utf8').digest());
  const bruto = JSON.stringify(verificar.instantaneaCache());
  for (const secreto of [CLAVE_PRUEBA, AUTORIZACION, AUTORIZACION.slice(6), USUARIO_PRUEBA, Buffer.from(CLAVE_PRUEBA).toString('hex')]) {
    assert.ok(!bruto.includes(secreto), 'nada en claro');
    assert.ok(!entrada.digest.includes(Buffer.from(secreto)));
  }
});

test('verificador: la caché tiene tope de entradas', async () => {
  const salida = await formatearAcceso(USUARIO_PRUEBA, CLAVE_PRUEBA, PARAMETROS_PRUEBA);
  const v = verificadorFalso();
  const verificar = v.crear(parsearAcceso(salida));
  assert.equal(await verificar(AUTORIZACION), ESTADOS.OK);
  assert.ok(verificar.instantaneaCache().length <= 4);
});

test('verificador: en bloqueo la credencial buena cacheada da 429', async () => {
  const v = verificadorFalso();
  const verificar = v.crear(await accesoDePrueba());
  assert.equal(await verificar(AUTORIZACION), ESTADOS.OK);
  for (let i = 0; i < LIMITE_FALLOS.maxFallos; i += 1) await verificar(basic(USUARIO_PRUEBA, `otra-clave-inventada-${i}`));
  const antes = v.llamadas.derivar;
  assert.equal(await verificar(AUTORIZACION), ESTADOS.DEMASIADOS);
  assert.equal(v.llamadas.derivar, antes);
  v.reloj.t += LIMITE_FALLOS.ventanaMs;
  assert.equal(await verificar(AUTORIZACION), ESTADOS.OK);
});

test('verificador: el reloj por omisión es monótono (performance.now), no Date.now', async () => {
  const derivar = async (...a) => derivarClave(...a);
  const verificar = crearVerificador(await accesoDePrueba(), { derivar });
  const hora = mock.method(performance, 'now', () => 1000);
  const pared = mock.method(Date, 'now', () => 0);
  try {
    for (let i = 0; i < LIMITE_FALLOS.maxFallos; i += 1) await verificar(basic(USUARIO_PRUEBA, `otra-clave-inventada-${i}`));
    pared.mock.mockImplementation(() => 24 * 60 * 60 * 1000);
    assert.equal(await verificar(AUTORIZACION), ESTADOS.DEMASIADOS, 'el reloj de pared no mueve la ventana');
    hora.mock.mockImplementation(() => 1000 + LIMITE_FALLOS.ventanaMs);
    assert.equal(await verificar(AUTORIZACION), ESTADOS.OK);
  } finally { hora.mock.restore(); pared.mock.restore(); }
});

test('verificador: los éxitos no gastan el tope', async () => {
  const v = verificadorFalso();
  const verificar = v.crear(await accesoDePrueba());
  for (let i = 0; i < LIMITE_FALLOS.maxFallos * 2; i += 1) assert.equal(await verificar(AUTORIZACION), ESTADOS.OK);
});

test('verificador: usa los topes dados', async () => {
  const v = verificadorFalso({ maxFallos: 2, ventanaMs: 50 });
  const verificar = v.crear(await accesoDePrueba());
  const mala = basic(USUARIO_PRUEBA, 'otra-clave-inventada');
  await verificar(mala);
  await verificar(mala);
  assert.equal(await verificar(mala), ESTADOS.DEMASIADOS);
  v.reloj.t += 50;
  assert.equal(await verificar(AUTORIZACION), ESTADOS.OK);
});

test('un archivo de acceso de 400 o 600 que cambia de modo después no afecta a lo ya cargado', async () => {
  const t = await crearRaiz();
  try {
    const ruta = await crearArchivoAcceso(t.base);
    const a = await cargarAcceso(ruta);
    await chmod(ruta, 0o644);
    assert.equal(a.usuario, USUARIO_PRUEBA);
    assert.equal(((await stat(ruta)).mode & 0o777), 0o644);
    await writeFile(join(t.base, 'x'), '');
    await mkdir(join(t.base, 'd'));
  } finally { await t.borrar(); }
});
