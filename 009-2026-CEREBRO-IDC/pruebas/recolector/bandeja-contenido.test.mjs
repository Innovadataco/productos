// cerebro-2: la BANDEJA lleva título y cuerpo con tope; el historial se parte en listarCommits y eventosDeCommit(sha).
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { parsearAbiertos, diferenciar, eventosDeCambio } from '../../recolector/bandeja.mjs';
import { listarCommits, eventosDeCommit, leerHistorial } from '../../recolector/fuente-bandeja.mjs';
import { crearGit } from '../../recolector/git.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { crearRepo, confirmar, entorno } from './apoyo/repo-git.mjs';

const AHORA = 1_800_000_000_000;
const HORA = 3_600_000;
const git = crearGit({ entorno: entorno(AHORA) });

const TEXTO = [
  '# Bandeja', '',
  '- [ ] **De CEO IDC para Líder de Fábrica · 13-12 12:35 · Revisar el plan inventado** → [ver](x.md)',
  '  - Primera línea del cuerpo con <b>etiqueta</b>.',
  '  - Segunda línea con «comillas» y ñ.',
  '- [ ] **Para Líder de Fábrica · 29-11 · pendiente de ejemplo:** hacer algo inventado',
  '- [x] **Para CEO IDC · 01-01** cerrado inventado',
  '- [ ] **Para CEO IDC · 13-12**',
  '  texto sin guion',
  '---',
  '> pie',
].join('\n');

test('bandeja contenido: cada ítem abierto lleva fecha, título y cuerpo', () => {
  const [a, b, c] = parsearAbiertos(TEXTO);
  assert.equal(a.fecha, '13-12 12:35');
  assert.equal(a.titulo, 'Revisar el plan inventado → [ver](x.md)');
  assert.equal(a.cuerpo, '- Primera línea del cuerpo con <b>etiqueta</b>.\n- Segunda línea con «comillas» y ñ.');
  assert.equal(b.fecha, '29-11');
  assert.equal(b.titulo, 'pendiente de ejemplo: hacer algo inventado');
  assert.equal(b.cuerpo, '');
  assert.equal(c.titulo, '');
  assert.equal(c.cuerpo, 'texto sin guion');
});

test('bandeja contenido: el cuerpo termina donde empieza otra línea sin sangría', () => {
  const abiertos = parsearAbiertos(TEXTO);
  assert.equal(abiertos.length, 3);
  assert.ok(!abiertos[2].cuerpo.includes('pie'));
});

test('bandeja contenido: tope de 300 para el título y 4000 para el cuerpo', () => {
  const texto = `- [ ] **Para CEO IDC · 13-12 · ${'t'.repeat(500)}**\n  ${'c'.repeat(5000)}`;
  const [a] = parsearAbiertos(texto);
  assert.equal(a.titulo.length, 300);
  assert.equal(a.titulo.at(-1), '…');
  assert.equal(a.cuerpo.length, 4000);
  assert.equal(a.cuerpo.at(-1), '…');
});

test('bandeja contenido: los eventos de cambio llevan texto (título) y detalle (cuerpo o null)', () => {
  const [a, b] = parsearAbiertos(TEXTO);
  const eventos = eventosDeCambio({ entran: [a, b], salen: [a] });
  assert.deepEqual(eventos.map((e) => [e.tipo, e.texto, e.detalle]), [
    ['MENSAJE', a.titulo, a.cuerpo],
    ['MENSAJE', b.titulo, null],
    ['CIERRE', a.titulo, a.cuerpo],
  ]);
});

test('bandeja contenido: un título vacío da texto null', () => {
  const [, , c] = parsearAbiertos(TEXTO);
  const [e] = eventosDeCambio({ entran: [c], salen: [] });
  assert.equal(e.texto, null);
  assert.equal(e.detalle, c.cuerpo);
});

test('bandeja contenido: la diferencia por clave no cambia', () => {
  const a = parsearAbiertos(TEXTO);
  const editado = parsearAbiertos(TEXTO.replace('hacer algo inventado', 'hacer otra cosa'));
  assert.deepEqual(diferenciar(a, editado), { entran: [], salen: [] });
});

async function conRepo(fn) {
  return conTemporal(async (d) => {
    const repo = crearRepo(path.join(d, 'odin'));
    const poner = (texto, ms) => confirmar(repo, { archivos: { 'BANDEJA.md': texto }, mensaje: 'cambio', ms });
    return fn({ repo, poner });
  });
}

test('historial partido: listarCommits da sha y hora; eventosDeCommit(sha) da los eventos del commit', async () => {
  await conRepo(async ({ repo, poner }) => {
    poner('# vacia\n', AHORA - 5 * HORA);
    const sha = poner(TEXTO, AHORA - 2 * HORA);
    const lista = await listarCommits({ git, repo });
    assert.deepEqual(lista.map((c) => c.ms), [AHORA - 2 * HORA, AHORA - 5 * HORA]);
    assert.equal(lista[0].sha, sha);
    const ev = await eventosDeCommit({ git, repo, sha, cache: new Map() });
    assert.deepEqual(ev.map((e) => [e.tipo, e.para, e.texto]), [
      ['MENSAJE', 'lider', 'Revisar el plan inventado → [ver](x.md)'],
      ['MENSAJE', 'lider', 'pendiente de ejemplo: hacer algo inventado'],
      ['MENSAJE', 'ceo_idc', null],
    ]);
  });
});

test('historial partido: la caché por sha se pasa por parámetro y evita volver a llamar a git', async () => {
  await conRepo(async ({ repo, poner }) => {
    const sha = poner(TEXTO, AHORA - HORA);
    const cache = new Map();
    let llamadas = 0;
    const contador = (...a) => { llamadas += 1; return git(...a); };
    const primero = await eventosDeCommit({ git: contador, repo, sha, cache });
    const tras = llamadas;
    assert.ok(tras > 0);
    assert.equal(cache.has(sha), true);
    const segundo = await eventosDeCommit({ git: contador, repo, sha, cache });
    assert.equal(llamadas, tras);
    assert.deepEqual(segundo, primero);
    const otra = await eventosDeCommit({ git: contador, repo, sha, cache: new Map() });
    assert.ok(llamadas > tras);
    assert.deepEqual(otra, primero);
  });
});

test('historial partido: sha mal formado o inexistente da null; leerHistorial usa la caché y lleva el texto', async () => {
  await conRepo(async ({ repo, poner }) => {
    poner(TEXTO, AHORA - HORA);
    assert.equal(await eventosDeCommit({ git, repo, sha: 'no-es-un-sha', cache: new Map() }), null);
    assert.equal(await eventosDeCommit({ git, repo, sha: 'a'.repeat(40), cache: new Map() }), null);
    const cache = new Map();
    const r = await leerHistorial({ git, repo, ahoraMs: AHORA, cache });
    assert.equal(r.ok, true);
    assert.equal(r.valor[0].texto, 'Revisar el plan inventado → [ver](x.md)');
    assert.equal(r.valor[0].ms, AHORA - HORA);
    assert.equal(cache.size, 1);
  });
});
