// @ts-check
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolverSalida, crearSalida, nombreCapturas, md5Archivo, raicesDelClon, resolverDestino } from './e2e/salida.mjs';

/** @type {string} */ let tmp;
/** @type {string} */ let clon;
/** @type {string} */ let worktree;
/** @type {string} */ let fuera;
/** @type {string[]} */ let prohibidas;

beforeEach(() => {
  tmp = realpathSync(mkdtempSync(join(tmpdir(), 'cerebro-salida-')));
  clon = join(tmp, 'clon');
  worktree = join(clon, '.claude', 'worktrees', 'pagina');
  fuera = join(tmp, 'boceto');
  mkdirSync(worktree, { recursive: true });
  mkdirSync(fuera);
  prohibidas = [clon, worktree];
});
afterEach(() => { rmSync(tmp, { recursive: true, force: true }); });

/** @param {string} ruta */
const rechaza = (ruta) => assert.throws(() => resolverSalida(ruta, prohibidas), /clon|absoluta|enlace/, ruta);

test('acepta una carpeta fuera del clon y devuelve su ruta real', () => {
  const destino = join(fuera, 'f3-20261217-1022');
  assert.equal(resolverSalida(destino, prohibidas), destino);
});

test('rechaza el clon mismo, el worktree y cualquier carpeta dentro de ellos', () => {
  for (const ruta of [clon, worktree, join(clon, 'x'), join(worktree, '009', 'capturas'), join(clon, '.claude', 'nueva')]) rechaza(ruta);
});

test('rechaza una ruta que entra al clon por `..`', () => {
  rechaza(join(fuera, '..', 'clon', 'capturas'));
  rechaza(`${fuera}/../clon/sub/../capturas`);
  rechaza(`${clon}/sub/../../clon/capturas`);
});

test('una ruta con `..` que sale del clon hacia afuera es válida', () => {
  const destino = join(clon, 'x', '..', '..', 'boceto', 'f3');
  assert.equal(resolverSalida(destino, prohibidas), join(tmp, 'boceto', 'f3'));
});

test('rechaza un enlace simbólico que apunta dentro del clon, en cualquier tramo de la ruta', () => {
  mkdirSync(join(clon, 'destino'));
  symlinkSync(join(clon, 'destino'), join(fuera, 'enlace'));
  rechaza(join(fuera, 'enlace'));
  rechaza(join(fuera, 'enlace', 'capturas'));
  rechaza(join(fuera, 'enlace', 'a', 'b'));
});

test('rechaza un enlace simbólico roto (no se sabe adónde apunta)', () => {
  symlinkSync(join(clon, 'no-existe'), join(fuera, 'roto'));
  rechaza(join(fuera, 'roto'));
  rechaza(join(fuera, 'roto', 'capturas'));
});

test('un enlace que apunta afuera del clon es válido y se resuelve a su destino real', () => {
  const otro = join(tmp, 'otro');
  mkdirSync(otro);
  symlinkSync(otro, join(fuera, 'enlace-bueno'));
  assert.equal(resolverSalida(join(fuera, 'enlace-bueno', 'f3'), prohibidas), join(otro, 'f3'));
});

test('una carpeta hermana con el mismo prefijo que el clon no es el clon', () => {
  const hermana = join(tmp, 'clon-otro', 'capturas');
  assert.equal(resolverSalida(hermana, prohibidas), hermana);
});

test('rechaza rutas relativas, vacías y que no son texto', () => {
  for (const mala of ['', 'capturas', './capturas', '../capturas', undefined, null, 5]) {
    assert.throws(() => resolverSalida(/** @type {any} */ (mala), prohibidas), /absoluta/, String(mala));
  }
});

test('sin carpetas prohibidas no se acepta nada (falla alto)', () => {
  assert.throws(() => resolverSalida(join(fuera, 'x'), []), /prohibidas/);
});

test('crearSalida crea la carpeta nueva y devuelve su ruta', () => {
  const destino = join(fuera, 'f3-1', 'sub');
  assert.equal(crearSalida(destino, prohibidas), destino);
  assert.deepEqual(readdirSync(join(fuera, 'f3-1')), ['sub']);
});

test('crearSalida no crea nada dentro del clon', () => {
  assert.throws(() => crearSalida(join(clon, 'capturas'), prohibidas));
  assert.deepEqual(readdirSync(clon), ['.claude']);
});

test('crearSalida no toca una carpeta que ya tiene archivos (las capturas no se borran ni se pisan)', () => {
  const destino = join(fuera, 'existente');
  mkdirSync(destino);
  writeFileSync(join(destino, 'previa.png'), 'previa');
  assert.throws(() => crearSalida(destino, prohibidas), /existe/);
  assert.equal(readFileSync(join(destino, 'previa.png'), 'utf8'), 'previa');
});

test('nombreCapturas: f3-AAAAMMDD-HHMM con la hora de Bogotá', () => {
  assert.equal(nombreCapturas(Date.UTC(2026, 11, 17, 15, 22, 0)), 'f3-20261217-1022');
  assert.equal(nombreCapturas(Date.UTC(2026, 11, 18, 5, 0, 0)), 'f3-20261218-0000');
  assert.equal(nombreCapturas(Date.UTC(2026, 11, 18, 4, 59, 59)), 'f3-20261217-2359');
  assert.equal(nombreCapturas(Date.UTC(2027, 0, 1, 4, 59, 0)), 'f3-20261231-2359');
});

test('md5Archivo calcula el md5 del contenido', () => {
  const archivo = join(fuera, 'a.png');
  writeFileSync(archivo, 'abc');
  assert.equal(md5Archivo(archivo), '900150983cd24fb0d6963f7d28e17f72');
});

test('raicesDelClon: sube hasta la carpeta 009-2026-CEREBRO-IDC y devuelve su padre', () => {
  const profundo = join(clon, '009-2026-CEREBRO-IDC', 'pruebas', 'sitio', 'e2e');
  mkdirSync(profundo, { recursive: true });
  assert.deepEqual(raicesDelClon(join(profundo, 'boceto.mjs')), [clon]);
});

test('raicesDelClon: sube hasta una carpeta con .git', () => {
  const profundo = join(tmp, 'otro', 'a', 'b');
  mkdirSync(profundo, { recursive: true });
  mkdirSync(join(tmp, 'otro', '.git'));
  assert.deepEqual(raicesDelClon(join(profundo, 'x.mjs')), [join(tmp, 'otro')]);
});

test('raicesDelClon: en un worktree (.git es un archivo) devuelve también el clon principal', () => {
  const principal = join(tmp, 'principal');
  const wt = join(principal, '.claude', 'worktrees', 'pagina');
  mkdirSync(join(principal, '.git', 'worktrees', 'pagina'), { recursive: true });
  mkdirSync(join(wt, 'sub'), { recursive: true });
  writeFileSync(join(wt, '.git'), `gitdir: ${join(principal, '.git', 'worktrees', 'pagina')}\n`);
  assert.deepEqual(raicesDelClon(join(wt, 'sub', 'x.mjs')).sort(), [principal, wt].sort());
});

test('raicesDelClon: sin .git ni 009-2026-CEREBRO-IDC arriba, falla alto', () => {
  assert.throws(() => raicesDelClon(join(fuera, 'x.mjs')), /clon/);
});

test('resolverDestino: el argumento manda y es la carpeta exacta', () => {
  assert.equal(resolverDestino({ argumento: join(fuera, 'mia'), entorno: { CEREBRO_BOCETOS: join(fuera, 'base') }, ahoraMs: 0 }), join(fuera, 'mia'));
});

test('resolverDestino: sin argumento usa CEREBRO_BOCETOS más el nombre con la hora de Bogotá', () => {
  const ahoraMs = Date.UTC(2026, 11, 17, 15, 22, 0);
  assert.equal(resolverDestino({ entorno: { CEREBRO_BOCETOS: join(fuera, 'base') }, ahoraMs }), join(fuera, 'base', 'f3-20261217-1022'));
});

test('resolverDestino: sin argumento ni CEREBRO_BOCETOS (o vacíos) falla alto', () => {
  for (const entorno of [{}, { CEREBRO_BOCETOS: '' }, { CEREBRO_BOCETOS: undefined }]) {
    assert.throws(() => resolverDestino({ entorno, ahoraMs: 0 }), /CEREBRO_BOCETOS/);
  }
  assert.throws(() => resolverDestino({ argumento: '', entorno: {}, ahoraMs: 0 }), /CEREBRO_BOCETOS/);
});
