// @ts-check
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { abrirNavegador } from './navegador.mjs';
import { generarBoceto } from './boceto.mjs';
import { fileURLToPath } from 'node:url';
import { md5Archivo, raicesDelClon } from './salida.mjs';

const PROHIBIDAS = raicesDelClon(fileURLToPath(import.meta.url));

/** @type {any} */ let navegador;
/** @type {string} */ let tmp;
before(async () => { navegador = await abrirNavegador(); tmp = mkdtempSync(join(tmpdir(), 'cerebro-boceto-')); });
after(async () => { await navegador?.close(); rmSync(tmp, { recursive: true, force: true }); });

test('el boceto genera 6 capturas PNG distintas, con md5, fuera del clon', async () => {
  const salida = join(tmp, 'f3-prueba');
  const hechos = await generarBoceto({ salida, prohibidas: PROHIBIDAS, navegador });
  assert.equal(hechos.length, 6);
  assert.deepEqual(readdirSync(salida).sort(), [
    '01-escritorio-nominal.png', '02-escritorio-1024.png', '03-foto-vieja.png', '04-sin-foto.png', '05-cargando.png', '06-celular-375.png',
  ]);
  for (const h of hechos) {
    const bytes = readFileSync(h.archivo);
    assert.deepEqual([...bytes.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], h.archivo);
    assert.ok(statSync(h.archivo).size > 2048, h.archivo);
    assert.equal(h.md5, md5Archivo(h.archivo));
  }
  assert.equal(new Set(hechos.map((h) => h.md5)).size, 6);
});

test('el boceto se niega a escribir dentro del clon', async () => {
  await assert.rejects(
    generarBoceto({ salida: join(PROHIBIDAS[0], 'capturas-prohibidas'), prohibidas: PROHIBIDAS, navegador }),
    /clon/,
  );
});
