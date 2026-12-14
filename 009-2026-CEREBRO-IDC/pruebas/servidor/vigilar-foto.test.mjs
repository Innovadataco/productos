// Vigilante de la foto: la verdad es la tupla (ino, size, mtimeMs); fs.watch de la CARPETA solo adelanta la revisión.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readFile, realpath, rename, rm, symlink, truncate, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crearVigilante, leerFoto } from '../../servidor/vigilar-foto.mjs';
import { FOTO, REVISION_FOTO_MS, TOPE_FOTO } from '../../servidor/constantes.mjs';
import { entregar } from '../../recolector/entrega.mjs';

const ANTIRREBOTE_MS = 50;
const KIB = 1024;
const RUTA_FIXTURE = new URL('../fixtures/foto.ficticio.json', import.meta.url);

async function carpeta() {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'cerebro-vig-')));
  const dir = join(base, 'entrega');
  await mkdir(dir, { mode: 0o700 });
  await chmod(dir, 0o700);
  return { dir, borrar: () => rm(base, { recursive: true, force: true }) };
}

/** Reloj de mano: nada corre solo; `disparar` ejecuta las tareas del tipo dado. */
function relojFalso() {
  const tareas = new Map();
  let n = 0;
  const poner = (tipo) => (funcion, ms) => { n += 1; tareas.set(n, { tipo, funcion, ms }); return n; };
  const quitar = (id) => { tareas.delete(id); };
  return {
    setTimeout: poner('plazo'), setInterval: poner('intervalo'), clearTimeout: quitar, clearInterval: quitar,
    activas: () => tareas.size,
    de: (tipo) => [...tareas.values()].filter((t) => t.tipo === tipo),
    disparar(tipo) { for (const [id, t] of [...tareas]) if (t.tipo === tipo) { if (tipo === 'plazo') tareas.delete(id); t.funcion(); } },
  };
}

/** Vigilante de carpeta falso: guarda el oyente y cuenta los cierres. */
function vigilanteFalso() {
  const f = { cierres: 0, errores: null, oyente: null, dir: null };
  f.vigilar = (dir, opciones, oyente) => {
    f.dir = dir;
    f.oyente = oyente;
    return { on: (evento, fn) => { if (evento === 'error') f.errores = fn; }, close: () => { f.cierres += 1; } };
  };
  return f;
}

const contar = () => { const c = { n: 0 }; c.alCambiar = async () => { c.n += 1; }; return c; };

test('la primera revisión llama a alCambiar y una tupla igual no vuelve a llamarlo', async () => {
  const t = await carpeta();
  const reloj = relojFalso();
  try {
    await writeFile(join(t.dir, FOTO), '{"a":1}');
    const c = contar();
    const v = crearVigilante({ raizReal: t.dir, alCambiar: c.alCambiar, vigilar: vigilanteFalso().vigilar, reloj });
    assert.equal(await v.revisar(), true);
    assert.equal(await v.revisar(), false);
    assert.equal(await v.revisar(), false);
    assert.equal(c.n, 1);
    v.detener();
  } finally { await t.borrar(); }
});

test('un cambio de tamaño o de mtime es una tupla nueva', async () => {
  const t = await carpeta();
  const reloj = relojFalso();
  try {
    const ruta = join(t.dir, FOTO);
    await writeFile(ruta, '{"a":1}');
    const c = contar();
    const v = crearVigilante({ raizReal: t.dir, alCambiar: c.alCambiar, vigilar: vigilanteFalso().vigilar, reloj });
    await v.revisar();
    await writeFile(ruta, '{"a":12}');
    assert.equal(await v.revisar(), true);
    await utimes(ruta, new Date(1e12), new Date(1e12));
    assert.equal(await v.revisar(), true);
    assert.equal(c.n, 3);
    v.detener();
  } finally { await t.borrar(); }
});

test('el rename atómico con mismo tamaño y mismo mtime cambia el inodo y se detecta', async () => {
  const t = await carpeta();
  const reloj = relojFalso();
  try {
    const ruta = join(t.dir, FOTO);
    await writeFile(ruta, '{"a":1}');
    await utimes(ruta, new Date(1e12), new Date(1e12));
    const c = contar();
    const v = crearVigilante({ raizReal: t.dir, alCambiar: c.alCambiar, vigilar: vigilanteFalso().vigilar, reloj });
    await v.revisar();
    const temporal = join(t.dir, '.foto.json.tmp-1');
    await writeFile(temporal, '{"a":2}');
    await utimes(temporal, new Date(1e12), new Date(1e12));
    await rename(temporal, ruta);
    assert.equal(await v.revisar(), true);
    assert.equal(c.n, 2);
    v.detener();
  } finally { await t.borrar(); }
});

test('sin foto: una sola llamada mientras siga ausente, y otra cuando aparece', async () => {
  const t = await carpeta();
  const reloj = relojFalso();
  try {
    const c = contar();
    const v = crearVigilante({ raizReal: t.dir, alCambiar: c.alCambiar, vigilar: vigilanteFalso().vigilar, reloj });
    assert.equal(await v.revisar(), true);
    assert.equal(await v.revisar(), false);
    assert.equal(c.n, 1);
    await writeFile(join(t.dir, FOTO), '{"a":1}');
    assert.equal(await v.revisar(), true);
    assert.equal(c.n, 2);
    v.detener();
  } finally { await t.borrar(); }
});

test('revisiones simultáneas se serializan: una sola llamada por tupla', async () => {
  const t = await carpeta();
  const reloj = relojFalso();
  try {
    await writeFile(join(t.dir, FOTO), '{"a":1}');
    const c = contar();
    const v = crearVigilante({ raizReal: t.dir, alCambiar: c.alCambiar, vigilar: vigilanteFalso().vigilar, reloj });
    await Promise.all([v.revisar(), v.revisar(), v.revisar(), v.revisar()]);
    assert.equal(c.n, 1);
    v.detener();
  } finally { await t.borrar(); }
});

test('si alCambiar falla, la tupla no se da por vista: se reintenta y nada escapa del temporizador', async () => {
  const t = await carpeta();
  const reloj = relojFalso();
  try {
    await writeFile(join(t.dir, FOTO), '{"a":1}');
    let llamadas = 0;
    const alCambiar = async () => { llamadas += 1; if (llamadas === 1) throw new Error('falla inventada'); };
    const v = crearVigilante({ raizReal: t.dir, alCambiar, vigilar: vigilanteFalso().vigilar, reloj });
    assert.equal(await v.revisar(), false);
    assert.equal(await v.revisar(), true);
    assert.equal(llamadas, 2);
    v.detener();
  } finally { await t.borrar(); }
});

test('el vigilante observa la CARPETA y el antirrebote junta ráfagas en una revisión a los 50 ms', async () => {
  const t = await carpeta();
  const reloj = relojFalso();
  const falso = vigilanteFalso();
  try {
    await writeFile(join(t.dir, FOTO), '{"a":1}');
    const c = contar();
    const v = crearVigilante({ raizReal: t.dir, alCambiar: c.alCambiar, vigilar: falso.vigilar, reloj });
    await v.revisar();
    assert.equal(falso.dir, t.dir);
    await writeFile(join(t.dir, FOTO), '{"a":12}');
    for (let i = 0; i < 5; i += 1) falso.oyente('rename', FOTO);
    assert.equal(reloj.de('plazo').length, 1);
    assert.equal(reloj.de('plazo')[0].ms, ANTIRREBOTE_MS);
    reloj.disparar('plazo');
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));
    assert.equal(c.n, 2);
    v.detener();
  } finally { await t.borrar(); }
});

test('un evento de otro archivo se ignora; sin nombre cuenta como posible cambio', async () => {
  const t = await carpeta();
  const reloj = relojFalso();
  const falso = vigilanteFalso();
  try {
    const v = crearVigilante({ raizReal: t.dir, alCambiar: async () => {}, vigilar: falso.vigilar, reloj });
    falso.oyente('change', 'otro.txt');
    assert.equal(reloj.de('plazo').length, 0);
    falso.oyente('rename', null);
    assert.equal(reloj.de('plazo').length, 1);
    v.detener();
  } finally { await t.borrar(); }
});

test('un error del vigilante de carpeta no tumba nada: sigue la revisión por stat cada REVISION_FOTO_MS', async () => {
  const t = await carpeta();
  const reloj = relojFalso();
  const falso = vigilanteFalso();
  try {
    const v = crearVigilante({ raizReal: t.dir, alCambiar: async () => {}, vigilar: falso.vigilar, reloj });
    assert.equal(typeof falso.errores, 'function');
    assert.doesNotThrow(() => falso.errores(new Error('inventado')));
    const [intervalo] = reloj.de('intervalo');
    assert.equal(intervalo.ms, REVISION_FOTO_MS);
    v.detener();
  } finally { await t.borrar(); }
});

test('si fs.watch no se puede abrir, el vigilante sigue solo con el stat periódico', async () => {
  const t = await carpeta();
  const reloj = relojFalso();
  try {
    await writeFile(join(t.dir, FOTO), '{"a":1}');
    const c = contar();
    const v = crearVigilante({ raizReal: t.dir, alCambiar: c.alCambiar, vigilar: () => { throw new Error('sin FSEvents'); }, reloj });
    assert.equal(reloj.de('intervalo').length, 1);
    await v.revisar();
    assert.equal(c.n, 1);
    v.detener();
  } finally { await t.borrar(); }
});

test('el tic del intervalo revisa la tupla', async () => {
  const t = await carpeta();
  const reloj = relojFalso();
  try {
    await writeFile(join(t.dir, FOTO), '{"a":1}');
    const c = contar();
    const v = crearVigilante({ raizReal: t.dir, alCambiar: c.alCambiar, vigilar: vigilanteFalso().vigilar, reloj });
    reloj.disparar('intervalo');
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(c.n, 1);
    v.detener();
  } finally { await t.borrar(); }
});

test('detener cierra el vigilante de carpeta, limpia todos los temporizadores y deja revisar() inerte', async () => {
  const t = await carpeta();
  const reloj = relojFalso();
  const falso = vigilanteFalso();
  try {
    await writeFile(join(t.dir, FOTO), '{"a":1}');
    const c = contar();
    const v = crearVigilante({ raizReal: t.dir, alCambiar: c.alCambiar, vigilar: falso.vigilar, reloj });
    falso.oyente('rename', FOTO);
    assert.equal(reloj.activas(), 2);
    v.detener();
    v.detener();
    assert.equal(falso.cierres, 1);
    assert.equal(reloj.activas(), 0);
    assert.equal(await v.revisar(), false);
    assert.equal(c.n, 0);
  } finally { await t.borrar(); }
});

test('leerFoto: lee foto.json de la raíz; un enlace, un archivo sobre el tope o la ausencia dan null', async () => {
  const t = await carpeta();
  try {
    assert.equal(await leerFoto(t.dir), null);
    await writeFile(join(t.dir, FOTO), Buffer.alloc(300 * KIB, 0x20));
    assert.equal((await leerFoto(t.dir)).length, 300 * KIB);
    await truncate(join(t.dir, FOTO), TOPE_FOTO + 1);
    assert.equal(await leerFoto(t.dir), null);
    await rm(join(t.dir, FOTO));
    await writeFile(join(t.dir, 'real.json'), '{"a":1}');
    await symlink(join(t.dir, 'real.json'), join(t.dir, FOTO));
    assert.equal(await leerFoto(t.dir), null);
  } finally { await t.borrar(); }
});

test('entrega real (rename atómico en carpeta 700): se detecta en a lo sumo 2 × REVISION_FOTO_MS solo con el stat', async () => {
  const t = await carpeta();
  try {
    const bytes = await readFile(RUTA_FIXTURE);
    assert.equal((await entregar({ dir: t.dir, bytes })).ok, true);
    const vistas = [];
    const alCambiar = async () => { vistas.push(Date.now()); };
    const v = crearVigilante({ raizReal: t.dir, alCambiar, vigilar: () => ({ on() {}, close() {} }) });
    await v.revisar();
    assert.equal(vistas.length, 1);
    const otra = Buffer.from(bytes.toString('utf8').replace('NOMINAL', 'ATENCION'));
    assert.notDeepEqual(otra, bytes);
    const inicio = Date.now();
    assert.equal((await entregar({ dir: t.dir, bytes: otra })).ok, true);
    while (vistas.length < 2 && Date.now() - inicio < 4 * REVISION_FOTO_MS) await new Promise((r) => setTimeout(r, 25));
    v.detener();
    assert.equal(vistas.length, 2);
    assert.ok(vistas[1] - inicio <= 2 * REVISION_FOTO_MS, `tardó ${vistas[1] - inicio} ms`);
  } finally { await t.borrar(); }
});
