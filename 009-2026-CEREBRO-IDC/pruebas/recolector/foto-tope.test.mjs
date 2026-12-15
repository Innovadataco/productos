import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { TAMANO_MAX_BYTES } from '../../sitio/esquema/esquema.mjs';
import { armarFoto, serializar } from '../../recolector/foto.mjs';
import { entradaFicticia } from './apoyo/foto-ficticia.mjs';

const FUENTE = fs.readFileSync(new URL('../../recolector/foto.mjs', import.meta.url), 'utf8');

test('foto tope: foto.mjs toma el tope de bytes del esquema, no una copia local', () => {
  assert.match(FUENTE, /import\s*\{[^}]*\bTAMANO_MAX_BYTES\b[^}]*\}\s*from\s*'\.\.\/sitio\/esquema\/esquema\.mjs'/);
  assert.doesNotMatch(FUENTE, /1024\s*\*\s*1024/);
  assert.doesNotMatch(FUENTE, /TOPE_FOTO_BYTES/);
});

test('foto tope: el esquema fija 1 MiB y la foto serializada cabe en el', () => {
  assert.equal(TAMANO_MAX_BYTES, 1024 * 1024);
  const r = serializar(armarFoto(entradaFicticia()));
  assert.equal(r.ok, true);
  assert.ok(r.valor.length > 0 && r.valor.length <= TAMANO_MAX_BYTES);
});
