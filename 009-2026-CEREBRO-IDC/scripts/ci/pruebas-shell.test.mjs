// Envoltorio de las pruebas de bash de 009 (candado: los *.test.sh corren dentro de `npm test`).
// Crea una prueba por cada scripts/ci/*.test.sh y la corre con bash; falla si no hay ninguno
// o si falta uno de los obligatorios (candado de datos reales y lint).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const CARPETA = dirname(fileURLToPath(import.meta.url));
const OBLIGATORIOS_SH = ['candado-datos-reales.test.sh', 'lint.test.sh'];
const TIEMPO_MAXIMO_MS = 120_000;

const archivosSh = readdirSync(CARPETA).filter((n) => n.endsWith('.test.sh')).sort();

test('hay al menos un *.test.sh en scripts/ci', () => {
  assert.ok(archivosSh.length > 0, 'no hay ningún *.test.sh: el envoltorio no probaría nada');
});

for (const nombre of OBLIGATORIOS_SH) {
  test(`existe el obligatorio ${nombre}`, () => {
    assert.ok(existsSync(join(CARPETA, nombre)), `falta ${nombre}`);
  });
}

for (const nombre of archivosSh) {
  test(`bash ${nombre} sale con 0`, () => {
    const { NODE_TEST_CONTEXT: _heredado, ...env } = process.env;
    const r = spawnSync('bash', [join(CARPETA, nombre)], { env, encoding: 'utf8', timeout: TIEMPO_MAXIMO_MS });
    assert.equal(r.status, 0, `${nombre} terminó con ${r.status}\n${r.stdout}\n${r.stderr}`);
    assert.match(r.stdout, /✅/, `${nombre} no imprimió su línea de éxito`);
  });
}
