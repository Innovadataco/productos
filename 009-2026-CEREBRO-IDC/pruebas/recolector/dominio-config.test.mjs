// --dominio-propio (fase 3): opcion del recolector. El dominio es inventado y no entra al repo real.
import test from 'node:test';
import assert from 'node:assert/strict';
import { leerConfig } from '../../recolector/config.mjs';

const OPCIONES = ['--odin', '--bandeja', '--sesiones-log', '--proyectos', '--vigia', '--repo-codigo', '--repo-gestion', '--estado', '--entrega', '--ejecutables', '--plist-web'];
const base = () => OPCIONES.flatMap((o) => [o, `/ruta/inventada${o}`]);
const FALLA = { ok: false, codigo: 'CONFIG' };
const etiqueta = (n) => 'a'.repeat(n);

test('dominio-config: sin la opcion, dominioPropio es null', () => {
  const r = leerConfig(base());
  assert.equal(r.ok, true);
  assert.equal(r.valor.dominioPropio, null);
});

test('dominio-config: un dominio valido se lee tal cual, en cualquier posicion', () => {
  for (const d of ['org-inventada.example', 'a.b.c.d.example', 'x1.example', `${etiqueta(63)}.example`]) {
    const r = leerConfig(['--dominio-propio', d, ...base()]);
    assert.equal(r.ok, true, d);
    assert.equal(r.valor.dominioPropio, d);
  }
  assert.equal(leerConfig([...base(), '--dominio-propio', 'org-inventada.example']).valor.dominioPropio, 'org-inventada.example');
});

test('dominio-config: un valor invalido hace fallar el arranque con CONFIG', () => {
  const malos = [
    'https://x.example', 'x.example/ruta', 'x.example:443', 'X.Example', 'x', '', ' x.example', 'x.example ', 'x..example', '-x.example', 'x-.example', 'x.-example',
    'a.b.c.d.e.example', 'x_y.example', 'x.example.', 'x.exämple', `${etiqueta(64)}.example`, 'x.example\n', '*.example', 'x@y.example',
  ];
  for (const d of malos) assert.deepEqual({ ...leerConfig(['--dominio-propio', d, ...base()]) }, FALLA, JSON.stringify(d));
});

test('dominio-config: mas de 253 caracteres falla', () => {
  const largo = [etiqueta(63), etiqueta(63), etiqueta(63), etiqueta(61), 'ex'].join('.');
  assert.ok(largo.length > 253, String(largo.length));
  assert.deepEqual({ ...leerConfig(['--dominio-propio', largo, ...base()]) }, FALLA);
});

test('dominio-config: la opcion repetida falla, aunque los dos valores sean validos', () => {
  assert.deepEqual({ ...leerConfig(['--dominio-propio', 'a.example', '--dominio-propio', 'b.example', ...base()]) }, FALLA);
  assert.deepEqual({ ...leerConfig(['--dominio-propio', 'a.example', '--dominio-propio', 'a.example', ...base()]) }, FALLA);
});

test('dominio-config: la opcion sola no reemplaza a las once obligatorias', () => {
  assert.deepEqual({ ...leerConfig(['--dominio-propio', 'a.example']) }, FALLA);
});
