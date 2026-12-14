// Constantes que el servidor y la página comparten por contrato: valores y relaciones entre ellas.
// Todo se importa de su módulo; si alguien cambia un número, esta prueba dice qué relación se rompe.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PING_MS, TIEMPO_SOCKET, TOPE_CLIENTES_EVENTOS, TOPE_FOTO } from '../servidor/constantes.mjs';
import { TAMANO_MAX_BYTES } from '../sitio/esquema/esquema.mjs';
import { SILENCIO_MAXIMO_MS } from '../sitio/app/sse.mjs';
import { LATIDO_VIVO_MS, SIN_DATOS_MS } from '../sitio/app/barra.mjs';

const TOPE_INACTIVIDAD_TUNEL_MS = 100 * 1000;

test('valores acordados del flujo de eventos', () => {
  assert.equal(TOPE_CLIENTES_EVENTOS, 10);
  assert.equal(PING_MS, 15000);
  assert.equal(SILENCIO_MAXIMO_MS, 120000);
  assert.equal(LATIDO_VIVO_MS, 45000);
  assert.equal(SIN_DATOS_MS, 180000);
});

test('el ping llega al menos 3 veces dentro del latido vivo de la página', () => {
  assert.ok(PING_MS * 3 <= LATIDO_VIVO_MS);
});

test('el ping es menor que el tiempo de socket del servidor y que la inactividad del túnel', () => {
  assert.ok(PING_MS < TIEMPO_SOCKET);
  assert.ok(PING_MS < TOPE_INACTIVIDAD_TUNEL_MS);
});

test('la página corta por silencio después de que su latido ya dejó de ser «vivo»', () => {
  assert.ok(LATIDO_VIVO_MS < SILENCIO_MAXIMO_MS);
  assert.ok(SILENCIO_MAXIMO_MS < SIN_DATOS_MS);
});

test('el tope de la foto que sirve el servidor es el del esquema (1 MiB), sin repetir el número', () => {
  assert.equal(TOPE_FOTO, TAMANO_MAX_BYTES);
  assert.equal(TOPE_FOTO, 1024 * 1024);
});
