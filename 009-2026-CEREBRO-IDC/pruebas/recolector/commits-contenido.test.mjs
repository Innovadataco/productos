// cerebro-2: los commits llevan su asunto (con tope de 300); el grupo de cada evento, la lista de asuntos.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { crearLectorGit } from '../../recolector/fuente-commits.mjs';
import { eventosCommit } from '../../recolector/derivar.mjs';
import { eventoValido } from '../../recolector/estado.mjs';
import { crearGit } from '../../recolector/git.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { crearRepo, confirmar, entorno } from './apoyo/repo-git.mjs';
import { MINUTO_MS } from '../../recolector/constantes.mjs';

const AHORA = 1_800_000_000_000;
const HORA = 3_600_000;
const MIN = MINUTO_MS;
const git = crearGit({ entorno: entorno(AHORA) });
const PI = '002-2026-PROTECCION-INFANTIL';

async function conRepos(fn) {
  return conTemporal(async (d) => {
    const rutas = {};
    for (const nombre of ['codigo', 'gestion', 'odin']) {
      rutas[nombre] = crearRepo(path.join(d, nombre));
      confirmar(rutas[nombre], { archivos: { 'base.txt': 'b' }, mensaje: 'base', ms: AHORA - 100 * HORA });
    }
    const repos = Object.fromEntries(Object.entries(rutas).map(([n, ruta]) => [n, { ruta, ref: 'main' }]));
    return fn({ rutas, lector: crearLectorGit({ git, repos }) });
  });
}

test('commits contenido: el lector trae el asunto de cada commit, tal cual (tildes, comillas, etiquetas)', async () => {
  await conRepos(async ({ rutas, lector }) => {
    confirmar(rutas.codigo, { archivos: { [`${PI}/a.txt`]: '1' }, mensaje: 'fix: corrige «ñandú» <b>x</b> "q"\n\ncuerpo que no sale', ms: AHORA - HORA });
    const r = await lector({ desdeMs: AHORA - 24 * HORA, hastaMs: AHORA });
    const c = r.valor.find((x) => x.repo === 'codigo' && x.ms === AHORA - HORA);
    assert.equal(c.asunto, 'fix: corrige «ñandú» <b>x</b> "q"');
    assert.equal(Object.hasOwn(c, 'sha'), false);
  });
});

test('commits contenido: un asunto de más de 300 caracteres se corta en 300 con «…»', async () => {
  await conRepos(async ({ rutas, lector }) => {
    confirmar(rutas.codigo, { archivos: { [`${PI}/a.txt`]: '1' }, mensaje: `feat: ${'a'.repeat(400)}`, ms: AHORA - HORA });
    const r = await lector({ desdeMs: AHORA - 24 * HORA, hastaMs: AHORA });
    const c = r.valor.find((x) => x.ms === AHORA - HORA);
    assert.equal(c.asunto.length, 300);
    assert.equal(c.asunto.at(-1), '…');
  });
});

const c = (ms, asunto, producto = PI) => ({ repo: 'codigo', ms, carpeta: producto, autoSync: false, asunto });
const nuevos = (commits) => eventosCommit({ commits, corteMs: AHORA - 30 * MIN, ahoraMs: AHORA });

test('commits contenido: un commit solo da texto = su asunto y detalle null', () => {
  const [e] = nuevos([c(AHORA - 5 * MIN, 'feat: uno')]);
  assert.equal(e.texto, 'feat: uno');
  assert.equal(e.detalle, null);
});

test('commits contenido: un grupo da el asunto del más nuevo y todos los asuntos, uno por línea, en detalle', () => {
  const [e] = nuevos([c(AHORA - 10 * MIN, 'viejo'), c(AHORA - 5 * MIN, 'nuevo'), c(AHORA - 7 * MIN, 'medio')]);
  assert.equal(e.cantidad, 3);
  assert.equal(e.texto, 'nuevo');
  assert.equal(e.detalle, 'nuevo\nmedio\nviejo');
});

test('commits contenido: sin asunto, texto y detalle son null; el detalle tiene tope de 4000', () => {
  const [sin] = nuevos([{ repo: 'codigo', ms: AHORA - 5 * MIN, carpeta: PI, autoSync: false }]);
  assert.deepEqual([sin.texto, sin.detalle], [null, null]);
  const muchos = Array.from({ length: 60 }, (_, i) => c(AHORA - (i + 1) * 20_000, `${'x'.repeat(290)}${i}`));
  const [grande] = nuevos(muchos);
  assert.ok(grande.detalle.length <= 4000);
  assert.equal(grande.detalle.at(-1), '…');
});

test('commits contenido: el evento con texto es un evento guardable en el estado', () => {
  const [e] = nuevos([c(AHORA - 5 * MIN, 'feat: uno'), c(AHORA - 6 * MIN, 'feat: dos')]);
  assert.equal(eventoValido(e), true);
  assert.equal(eventoValido({ ...e, texto: 5 }), false);
  assert.equal(eventoValido({ ...e, detalle: 'x'.repeat(4001) }), false);
  const { texto: _t, detalle: _d, ...viejo } = e;
  assert.equal(eventoValido(viejo), true, 'un estado guardado antes de cerebro-2 sigue siendo válido');
});
