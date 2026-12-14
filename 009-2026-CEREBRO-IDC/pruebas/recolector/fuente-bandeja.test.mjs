import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { leerBandeja, leerHistorial } from '../../recolector/fuente-bandeja.mjs';
import { crearGit } from '../../recolector/git.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { crearRepo, confirmar, entorno } from './apoyo/repo-git.mjs';
import { instantanea } from './apoyo/instantanea.mjs';

const AHORA = 1_800_000_000_000;
const HORA = 3_600_000;
const git = crearGit({ entorno: entorno(AHORA) });

const item = (cab, titulo = 'titulo inventado') => `- [ ] **${cab}** ${titulo}`;
const cerrado = (cab) => `- [x] **${cab}** hecho`;
const A = 'De Fábrica PI para Líder de Fábrica · 13-12 10:00';
const B = 'De Líder de Fábrica para CEO IDC · 13-12';
const C = 'Para CEO IDC · 13-12';

function bandeja(...lineas) { return `# BANDEJA\n\n${lineas.join('\n')}\n`; }

async function conRepo(fn) {
  return conTemporal(async (d) => {
    const repo = crearRepo(path.join(d, 'odin'));
    const poner = (texto, ms, mensaje = 'cambio') => confirmar(repo, { archivos: { 'BANDEJA.md': texto }, mensaje, ms });
    return fn({ repo, poner, d });
  });
}

const leer = (repo, extra = {}) => leerHistorial({ git, repo, ahoraMs: AHORA, ...extra });
const resumen = (r) => r.valor.map((e) => `${e.tipo}:${e.de}>${e.para}@${e.ms}`);

test('bandeja (archivo): lee los items abiertos de la BANDEJA en disco', async () => {
  await conTemporal(async (d) => {
    const archivo = path.join(d, 'BANDEJA.md');
    fs.writeFileSync(archivo, bandeja(item(A), cerrado(B), item(C)));
    const r = await leerBandeja({ archivo });
    assert.equal(r.ok, true);
    assert.deepEqual(r.valor.map((i) => `${i.de}>${i.para}`), ['fabrica_pi>lider', 'null>ceo_idc']);
    assert.ok(Object.isFrozen(r));
  });
});

test('bandeja (archivo): archivo ausente, carpeta, enlace o mayor de 1 MB dan FUENTE', async () => {
  await conTemporal(async (d) => {
    const real = path.join(d, 'real.md');
    fs.writeFileSync(real, bandeja(item(A)));
    fs.symlinkSync(real, path.join(d, 'enlace.md'));
    fs.mkdirSync(path.join(d, 'carpeta.md'));
    const grande = path.join(d, 'grande.md');
    fs.writeFileSync(grande, `${bandeja(item(A))}${'x'.repeat(1024 * 1024)}`);
    for (const nombre of ['no-existe.md', 'enlace.md', 'carpeta.md', 'grande.md']) {
      assert.deepEqual({ ...(await leerBandeja({ archivo: path.join(d, nombre) })) }, { ok: false, codigo: 'FUENTE' }, nombre);
    }
    assert.deepEqual({ ...(await leerBandeja({ archivo: 'relativa.md' })) }, { ok: false, codigo: 'FUENTE' });
    assert.deepEqual({ ...(await leerBandeja({})) }, { ok: false, codigo: 'FUENTE' });
  });
});

test('bandeja (archivo): justo en el tope de 1 MB todavia se lee', async () => {
  await conTemporal(async (d) => {
    const archivo = path.join(d, 'b.md');
    const base = bandeja(item(A));
    fs.writeFileSync(archivo, base + 'y'.repeat(1024 * 1024 - Buffer.byteLength(base)));
    assert.equal(fs.statSync(archivo).size, 1024 * 1024);
    assert.equal((await leerBandeja({ archivo })).ok, true);
  });
});

test('historial: un item que entra es MENSAJE con la hora del commit', async () => {
  await conRepo(async ({ repo, poner }) => {
    poner(bandeja(), AHORA - 5 * HORA, 'vacia');
    poner(bandeja(item(A)), AHORA - 2 * HORA);
    const r = await leer(repo);
    assert.equal(r.ok, true);
    assert.deepEqual(resumen(r), [`MENSAJE:fabrica_pi>lider@${AHORA - 2 * HORA}`]);
  });
});

test('historial: la hora sale del commit, nunca del texto del item (hora mal escrita o inventada)', async () => {
  await conRepo(async ({ repo, poner }) => {
    poner(bandeja(), AHORA - 5 * HORA);
    poner(bandeja(item('De Fábrica PI para Líder de Fábrica · 13-12 03:33')), AHORA - 3 * HORA);
    poner(bandeja(item('De Fábrica PI para Líder de Fábrica · 13-12 03:33'), item('De Líder de Fábrica para CEO IDC · 99-99 9h7')), AHORA - HORA);
    const r = await leer(repo);
    assert.deepEqual(resumen(r), [`MENSAJE:lider>ceo_idc@${AHORA - HORA}`, `MENSAJE:fabrica_pi>lider@${AHORA - 3 * HORA}`]);
  });
});

test('historial: un item que sale (se marca [x]) es CIERRE con la hora de ese commit', async () => {
  await conRepo(async ({ repo, poner }) => {
    poner(bandeja(item(B)), AHORA - 30 * HORA);
    poner(bandeja(cerrado(B)), AHORA - 4 * HORA);
    const r = await leer(repo);
    assert.deepEqual(resumen(r), [`CIERRE:lider>ceo_idc@${AHORA - 4 * HORA}`]);
  });
});

test('historial: editar el titulo, mover el item o cambiar el espaciado no da eventos', async () => {
  await conRepo(async ({ repo, poner }) => {
    poner(bandeja(item(A, 'uno'), item(C, 'dos')), AHORA - 30 * HORA);
    poner(bandeja(item(C, 'dos editado y mas largo'), item(A, 'uno')), AHORA - 4 * HORA);
    poner(`# otro encabezado\n\n\n${item(A, 'uno otra vez')}\n${item(C, 'dos')}\n`, AHORA - 2 * HORA);
    const r = await leer(repo);
    assert.equal(r.ok, true);
    assert.deepEqual(resumen(r), []);
  });
});

test('historial: dos items iguales y se cierra uno da un solo CIERRE', async () => {
  await conRepo(async ({ repo, poner }) => {
    poner(bandeja(item(A, 'x'), item(A, 'y')), AHORA - 30 * HORA);
    poner(bandeja(item(A, 'x')), AHORA - 3 * HORA);
    assert.deepEqual(resumen(await leer(repo)), [`CIERRE:fabrica_pi>lider@${AHORA - 3 * HORA}`]);
  });
});

test('historial: el primer commit del repo (sin padre) cuenta todos sus items como MENSAJE', async () => {
  await conRepo(async ({ repo, poner }) => {
    poner(bandeja(item(A), item(C)), AHORA - HORA);
    const r = await leer(repo);
    assert.equal(r.ok, true);
    assert.deepEqual(resumen(r).sort(), [`MENSAJE:fabrica_pi>lider@${AHORA - HORA}`, `MENSAJE:null>ceo_idc@${AHORA - HORA}`].sort());
  });
});

test('historial: si el archivo se borra, todos sus items abiertos se cierran', async () => {
  await conRepo(async ({ repo, poner, d }) => {
    poner(bandeja(item(A)), AHORA - 30 * HORA);
    fs.rmSync(path.join(repo, 'BANDEJA.md'));
    confirmar(repo, { archivos: { 'otro.txt': 'x' }, mensaje: 'borra', ms: AHORA - 2 * HORA });
    assert.deepEqual(resumen(await leer(repo)), [`CIERRE:fabrica_pi>lider@${AHORA - 2 * HORA}`]);
    assert.ok(d);
  });
});

test('historial: ventana de 24 h (25 h fuera, 24 h justas y 23 h dentro) y el commit viejo sirve de padre', async () => {
  await conRepo(async ({ repo, poner }) => {
    poner(bandeja(item(A)), AHORA - 25 * HORA);
    poner(bandeja(item(A), item(B)), AHORA - 24 * HORA);
    poner(bandeja(item(A), item(B), item(C)), AHORA - 23 * HORA);
    const r = await leer(repo);
    assert.deepEqual(resumen(r), [`MENSAJE:null>ceo_idc@${AHORA - 23 * HORA}`, `MENSAJE:lider>ceo_idc@${AHORA - 24 * HORA}`]);
  });
});

test('historial: un commit que no toca BANDEJA.md no genera nada', async () => {
  await conRepo(async ({ repo, poner }) => {
    poner(bandeja(item(A)), AHORA - 6 * HORA);
    confirmar(repo, { archivos: { 'otro.txt': 'x' }, mensaje: 'ajeno', ms: AHORA - 2 * HORA });
    assert.deepEqual(resumen(await leer(repo)), [`MENSAJE:fabrica_pi>lider@${AHORA - 6 * HORA}`]);
  });
});

test('historial: roles desconocidos cuentan sin evento y el texto no se filtra al resultado', async () => {
  await conRepo(async ({ repo, poner }) => {
    poner(bandeja(), AHORA - 6 * HORA);
    poner(bandeja(
      item('De Marta Inventada para Líder de Fábrica · 13-12', 'pagar 4.500.000 en /Users/inventado'),
      item('De Líder de Fábrica para Dirección · 13-12', 'secreto-xyz'),
    ), AHORA - 2 * HORA);
    const r = await leer(repo);
    assert.deepEqual(resumen(r), [`MENSAJE:null>lider@${AHORA - 2 * HORA}`]);
    const texto = JSON.stringify(r);
    for (const dato of ['4.500.000', '/Users', 'secreto-xyz', 'Marta', 'pagar']) assert.equal(texto.includes(dato), false, dato);
  });
});

test('historial: del mas nuevo al mas viejo y con solo tipo, de, para y ms', async () => {
  await conRepo(async ({ repo, poner }) => {
    poner(bandeja(item(A)), AHORA - 9 * HORA);
    poner(bandeja(item(A), item(B)), AHORA - 5 * HORA);
    poner(bandeja(item(B)), AHORA - HORA);
    const r = await leer(repo);
    assert.deepEqual(r.valor.map((e) => e.ms), [AHORA - HORA, AHORA - 5 * HORA, AHORA - 9 * HORA]);
    for (const e of r.valor) assert.deepEqual(Object.keys(e).sort(), ['de', 'ms', 'para', 'tipo']);
    assert.ok(Object.isFrozen(r.valor));
  });
});

test('historial: repo inexistente, sin commits o sin git da FUENTE', async () => {
  await conTemporal(async (d) => {
    assert.deepEqual({ ...(await leer(path.join(d, 'no-existe'))) }, { ok: false, codigo: 'FUENTE' });
    const vacio = crearRepo(path.join(d, 'vacio'));
    assert.deepEqual({ ...(await leer(vacio)) }, { ok: false, codigo: 'FUENTE' });
    assert.deepEqual({ ...(await leer('relativa')) }, { ok: false, codigo: 'FUENTE' });
  });
});

test('historial (criterio 7): leer el historial no cambia ni un byte ni un mtime de .git', async () => {
  await conRepo(async ({ repo, poner }) => {
    poner(bandeja(item(A)), AHORA - 6 * HORA);
    poner(bandeja(item(A), item(B)), AHORA - 2 * HORA);
    const futuro = new Date(AHORA);
    fs.utimesSync(path.join(repo, 'BANDEJA.md'), futuro, futuro);
    const antes = instantanea(path.join(repo, '.git'));
    const r = await leer(repo);
    assert.equal(r.ok, true);
    assert.deepEqual(instantanea(path.join(repo, '.git')), antes);
  });
});

// ---------- "no existe" frente a otras fallas de git show (ronda 3, punto 5) ----------

/** git real, salvo que `show` falla con SALIDA (como un objeto danado o ilegible). */
const gitQueFallaEnShow = (real) => async (repo, args) => (args[0] === 'show' ? { ok: false, codigo: 'SALIDA' } : real(repo, args));

test('historial: si el archivo esta en el padre y git show falla por otra causa, da FUENTE (no se lee como vacio)', async () => {
  await conRepo(async ({ repo, poner }) => {
    poner(bandeja(item(A)), AHORA - 6 * HORA);
    poner(bandeja(item(A), item(B)), AHORA - 2 * HORA);
    const r = await leerHistorial({ git: gitQueFallaEnShow(git), repo, ahoraMs: AHORA });
    assert.deepEqual({ ...r }, { ok: false, codigo: 'FUENTE' });
  });
});

test('historial: con un objeto danado de verdad (blob borrado de .git), da FUENTE', async () => {
  await conRepo(async ({ repo, poner }) => {
    poner(bandeja(item(A)), AHORA - 6 * HORA);
    poner(bandeja(item(A), item(B)), AHORA - 2 * HORA);
    const blob = execFileSync('git', ['rev-parse', 'HEAD~1:BANDEJA.md'], { cwd: repo, env: entorno(AHORA), encoding: 'utf8' }).trim();
    const objeto = path.join(repo, '.git', 'objects', blob.slice(0, 2), blob.slice(2));
    fs.chmodSync(objeto, 0o600);
    fs.rmSync(objeto);
    assert.deepEqual({ ...(await leer(repo)) }, { ok: false, codigo: 'FUENTE' });
  });
});

test('historial: el archivo ausente en el padre (se crea despues del primer commit) sigue contando sus items como MENSAJE', async () => {
  await conRepo(async ({ repo, d }) => {
    confirmar(repo, { archivos: { 'otro.txt': 'x' }, mensaje: 'sin bandeja', ms: AHORA - 30 * HORA });
    confirmar(repo, { archivos: { 'BANDEJA.md': bandeja(item(A)) }, mensaje: 'crea', ms: AHORA - 2 * HORA });
    assert.deepEqual(resumen(await leer(repo)), [`MENSAJE:fabrica_pi>lider@${AHORA - 2 * HORA}`]);
    assert.ok(d);
  });
});

test('historial: un commit raiz con el archivo da MENSAJE (sin padre se lee como vacio)', async () => {
  await conRepo(async ({ repo, poner }) => {
    poner(bandeja(item(A)), AHORA - 2 * HORA);
    assert.deepEqual(resumen(await leer(repo)), [`MENSAJE:fabrica_pi>lider@${AHORA - 2 * HORA}`]);
  });
});

test('historial: el tope de 1 MB se mide en bytes, no en caracteres (texto multibyte que pasa de 1 MB en bytes)', async () => {
  await conRepo(async ({ repo, poner }) => {
    poner(bandeja(item(A)), AHORA - 6 * HORA);
    const relleno = `${'ñ'.repeat(600_000)}\n`;
    assert.ok(relleno.length < 1024 * 1024 && Buffer.byteLength(relleno) > 1024 * 1024);
    poner(`${bandeja(item(A))}${relleno}`, AHORA - 2 * HORA);
    assert.deepEqual({ ...(await leer(repo)) }, { ok: false, codigo: 'FUENTE' });
  });
});
