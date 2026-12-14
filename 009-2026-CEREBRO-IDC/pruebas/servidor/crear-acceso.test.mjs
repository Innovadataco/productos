// crear-acceso: pregunta usuario y clave, valida, escribe el archivo con modo 600 y no imprime secretos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stat, readFile, readdir, mkdir, writeFile, symlink } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EventEmitter } from 'node:events';
import { crearAcceso, leerDeTerminal } from '../../servidor/crear-acceso.mjs';
import { cargarAcceso } from '../../servidor/acceso.mjs';
import { analizarLogin, derivarClave } from '../../servidor/credenciales.mjs';
import { ACCESO } from '../../servidor/constantes.mjs';
import { crearRaiz, cuerpoLogin, USUARIO_PRUEBA, CLAVE_PRUEBA, PARAMETROS_PRUEBA } from './ayuda.mjs';

const PROGRAMA = fileURLToPath(new URL('../../servidor/crear-acceso.mjs', import.meta.url));

/** Entrada simulada: responde en orden y recuerda cuáles preguntas pidieron ocultar la escritura. */
function consola(respuestas) {
  const cola = [...respuestas];
  const salida = [];
  const preguntas = [];
  return {
    salida,
    preguntas,
    leer: async (pregunta, { oculto = false } = {}) => {
      preguntas.push({ pregunta, oculto });
      if (cola.length === 0) throw new Error('sin respuestas');
      return cola.shift();
    },
    escribir: (texto) => { salida.push(texto); },
  };
}

const otra = 'otra-clave-inventada-dos';

test('escribe el archivo en 600, la carpeta en 700, el hash verifica y dice solo «acceso creado»', async () => {
  const t = await crearRaiz();
  try {
    const ruta = join(t.base, 'nueva', 'idc-cerebro', 'acceso');
    const c = consola([USUARIO_PRUEBA, CLAVE_PRUEBA, CLAVE_PRUEBA]);
    await crearAcceso({ ruta, leer: c.leer, escribir: c.escribir, parametros: PARAMETROS_PRUEBA });
    assert.equal((await stat(ruta)).mode & 0o777, 0o600);
    assert.equal((await stat(join(t.base, 'nueva', 'idc-cerebro'))).mode & 0o777, 0o700);
    const acceso = await cargarAcceso(ruta);
    assert.equal(acceso.usuario, USUARIO_PRUEBA);
    assert.deepEqual(await derivarClave(CLAVE_PRUEBA, acceso.sal, acceso.hash.length, acceso), acceso.hash);
    assert.notDeepEqual(await derivarClave(otra, acceso.sal, acceso.hash.length, acceso), acceso.hash);
    assert.equal(c.salida.join('').trim().split('\n').at(-1), 'acceso creado');
    const todo = c.salida.join('') + c.preguntas.map((p) => p.pregunta).join('');
    assert.ok(!todo.includes(CLAVE_PRUEBA));
    assert.ok(!todo.includes((await readFile(ruta, 'utf8')).split('$').at(-1).trim()));
    assert.deepEqual(c.preguntas.map((p) => p.oculto), [false, true, true]);
    assert.deepEqual(await readdir(join(t.base, 'nueva', 'idc-cerebro')), ['acceso'], 'sin temporales');
  } finally { await t.borrar(); }
});

test('clave de menos de 12 caracteres, claves distintas y usuario inválido se rechazan sin escribir', async () => {
  const t = await crearRaiz();
  try {
    const ruta = join(t.base, 'acceso');
    const casos = {
      'clave corta': [USUARIO_PRUEBA, 'corta-123', 'corta-123'],
      'justo 11': [USUARIO_PRUEBA, 'a'.repeat(11), 'a'.repeat(11)],
      'no coinciden': [USUARIO_PRUEBA, CLAVE_PRUEBA, otra],
      'usuario corto': ['ab', CLAVE_PRUEBA, CLAVE_PRUEBA],
      'usuario con mayúsculas': ['Usuario-Prueba', CLAVE_PRUEBA, CLAVE_PRUEBA],
      'usuario con dos puntos': ['usuario:prueba', CLAVE_PRUEBA, CLAVE_PRUEBA],
      'usuario largo': ['a'.repeat(33), CLAVE_PRUEBA, CLAVE_PRUEBA],
      'usuario vacío': ['', CLAVE_PRUEBA, CLAVE_PRUEBA],
    };
    for (const [nombre, respuestas] of Object.entries(casos)) {
      const c = consola(respuestas);
      await assert.rejects(crearAcceso({ ruta, leer: c.leer, escribir: c.escribir, parametros: PARAMETROS_PRUEBA }), nombre);
      const todo = c.salida.join('');
      assert.ok(!todo.includes(CLAVE_PRUEBA) && !todo.includes(otra) && !todo.includes('corta-123'), nombre);
      await assert.rejects(stat(ruta), nombre);
    }
    const ok = consola([USUARIO_PRUEBA, 'a'.repeat(12), 'a'.repeat(12)]);
    await crearAcceso({ ruta, leer: ok.leer, escribir: ok.escribir, parametros: PARAMETROS_PRUEBA });
    assert.equal((await stat(ruta)).mode & 0o777, 0o600);
  } finally { await t.borrar(); }
});

test('si el archivo existe pide «s» para reemplazarlo; otra respuesta lo deja intacto', async () => {
  const t = await crearRaiz();
  try {
    const ruta = join(t.base, 'acceso');
    await writeFile(ruta, 'contenido-previo\n', { mode: 0o600 });
    for (const resp of ['n', '', 'S', 'si']) {
      const c = consola([resp]);
      await assert.rejects(crearAcceso({ ruta, leer: c.leer, escribir: c.escribir, parametros: PARAMETROS_PRUEBA }), resp);
      assert.equal(await readFile(ruta, 'utf8'), 'contenido-previo\n');
    }
    const c = consola(['s', USUARIO_PRUEBA, CLAVE_PRUEBA, CLAVE_PRUEBA]);
    await crearAcceso({ ruta, leer: c.leer, escribir: c.escribir, parametros: PARAMETROS_PRUEBA });
    assert.equal((await cargarAcceso(ruta)).usuario, USUARIO_PRUEBA);
    assert.equal((await stat(ruta)).mode & 0o777, 0o600);
  } finally { await t.borrar(); }
});

test('rechaza ruta relativa y destino que no es archivo regular (carpeta o enlace)', async () => {
  const t = await crearRaiz();
  try {
    const c0 = consola([]);
    await assert.rejects(crearAcceso({ ruta: 'relativa/acceso', leer: c0.leer, escribir: c0.escribir, parametros: PARAMETROS_PRUEBA }));
    await mkdir(join(t.base, 'carpeta'));
    await symlink(join(t.base, 'carpeta'), join(t.base, 'enlace'));
    for (const ruta of [join(t.base, 'carpeta'), join(t.base, 'enlace')]) {
      const c = consola(['s', USUARIO_PRUEBA, CLAVE_PRUEBA, CLAVE_PRUEBA]);
      await assert.rejects(crearAcceso({ ruta, leer: c.leer, escribir: c.escribir, parametros: PARAMETROS_PRUEBA }), ruta);
    }
  } finally { await t.borrar(); }
});

test('el programa exige una TTY y una sola opción --acceso; sin TTY no crea nada ni imprime secretos', async () => {
  const t = await crearRaiz();
  try {
    const ruta = join(t.base, 'acceso');
    const sinTty = spawnSync(process.execPath, [PROGRAMA, '--acceso', ruta], { encoding: 'utf8', input: `${USUARIO_PRUEBA}\n${CLAVE_PRUEBA}\n${CLAVE_PRUEBA}\n`, timeout: 10 * 1000 });
    assert.notEqual(sinTty.status, 0);
    assert.ok(!(sinTty.stdout + sinTty.stderr).includes(CLAVE_PRUEBA));
    assert.ok(!(sinTty.stdout + sinTty.stderr).includes(t.base));
    await assert.rejects(stat(ruta));
    for (const args of [[], ['--acceso'], ['--acceso', 'relativa'], ['--acceso', ruta, '--otra', 'x'], [`--acceso=${ruta}`]]) {
      const r = spawnSync(process.execPath, [PROGRAMA, ...args], { encoding: 'utf8', input: '', timeout: 10 * 1000 });
      assert.notEqual(r.status, 0, JSON.stringify(args));
    }
  } finally { await t.borrar(); }
});

test('la clave tiene tope: 1024 unidades se aceptan (y el servidor las acepta); 1025 se rechazan', async () => {
  const t = await crearRaiz();
  try {
    const ruta = join(t.base, 'acceso');
    const larga = 'a'.repeat(ACCESO.claveDadaMax);
    const c = consola([USUARIO_PRUEBA, larga, larga]);
    await crearAcceso({ ruta, leer: c.leer, escribir: c.escribir, parametros: PARAMETROS_PRUEBA });
    assert.deepEqual(analizarLogin(cuerpoLogin(USUARIO_PRUEBA, larga)), { usuario: USUARIO_PRUEBA, clave: larga });
    const demasiada = `${larga}a`;
    const c2 = consola(['s', USUARIO_PRUEBA, demasiada, demasiada]);
    await assert.rejects(crearAcceso({ ruta, leer: c2.leer, escribir: c2.escribir, parametros: PARAMETROS_PRUEBA }));
    assert.ok(!c2.salida.join('').includes(demasiada));
  } finally { await t.borrar(); }
});

/** TTY simulada: emite trozos y recuerda lo escrito y los cambios de modo crudo. */
function terminalFalsa() {
  const entrada = Object.assign(new EventEmitter(), { modos: [], setEncoding() {}, resume() {}, pause() {}, setRawMode(v) { this.modos.push(v); } });
  const escrito = [];
  return { entrada, escrito, salida: { write: (t) => { escrito.push(t); } } };
}

test('leerDeTerminal descarta los trozos que empiezan con ESC (flechas) y no hace eco de la clave', async () => {
  const f = terminalFalsa();
  const leer = leerDeTerminal(f.entrada, f.salida);
  const clave = leer('Clave: ', { oculto: true });
  for (const trozo of ['\u001b[A', '\u001b[D', 'ab', '\u001b[3~', 'c', '\r']) f.entrada.emit('data', trozo);
  assert.equal(await clave, 'abc');
  assert.ok(!f.escrito.join('').includes('abc'));
  assert.deepEqual(f.entrada.modos, [true, false]);
  const usuario = leerDeTerminal(f.entrada, f.salida)('Usuario: ', { oculto: false });
  for (const trozo of ['\u001b[B', 'xy', '\u007f', 'z', '\n']) f.entrada.emit('data', trozo);
  assert.equal(await usuario, 'xz');
  assert.equal(f.entrada.listenerCount('data'), 0);
});

test('leerDeTerminal: Ctrl+C cancela y restaura el modo', async () => {
  const f = terminalFalsa();
  const p = leerDeTerminal(f.entrada, f.salida)('Clave: ', { oculto: true });
  f.entrada.emit('data', 'a');
  f.entrada.emit('data', '\u0003');
  await assert.rejects(p, /cancelado/);
  assert.deepEqual(f.entrada.modos, [true, false]);
});
