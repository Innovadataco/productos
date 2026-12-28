// Constantes que el servidor y la página comparten por contrato: valores y relaciones entre ellas.
// Todo se importa de su módulo; si alguien cambia un número, esta prueba dice qué relación se rompe.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PING_MS, TIEMPO_SOCKET, TOPE_CLIENTES_EVENTOS, TOPE_FOTO } from '../servidor/constantes.mjs';
import { TAMANO_MAX_BYTES } from '../sitio/esquema/esquema.mjs';
import { SILENCIO_MAXIMO_MS } from '../sitio/app/sse.mjs';
import { LATIDO_VIVO_MS, SIN_DATOS_MS } from '../sitio/app/barra.mjs';
import { INTERVALO_LECTURA_MS } from '../sitio/app/ciclo.mjs';
import { LATIDO_FOTO_MS, TOPE_CORRIDA_MS, MARGEN_CANDADO_MS, SEGUNDO_MS, NOMBRE_ROL, MINUTO_MS, HORA_MS } from '../recolector/constantes.mjs';
import { LISTAS_MONITOR, MONITOR_TRABAJANDO_ROLES_MAX, ETAPA_VIGENTE_MIN, TOKENS_MINUTOS } from '../sitio/esquema/monitor-esquema.mjs';

const TOPE_INACTIVIDAD_TUNEL_MS = 100 * 1000;
const SCRIPT_RECOLECTAR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../scripts/recolectar.sh');
const entero = (texto, nombre) => Number(new RegExp(`^${nombre}=([0-9]+)$`, 'm').exec(texto)?.[1]);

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

test('el latido del residente no pasa de la lectura de la página, que va antes de «sin datos»', () => {
  assert.ok(LATIDO_FOTO_MS <= INTERVALO_LECTURA_MS);
  assert.ok(INTERVALO_LECTURA_MS < SIN_DATOS_MS);
});

test('el tope de una corrida del residente es el TOPE_SEGUNDOS de recolectar.sh (leído de su texto)', () => {
  const script = fs.readFileSync(SCRIPT_RECOLECTAR, 'utf8');
  assert.equal(TOPE_CORRIDA_MS, entero(script, 'TOPE_SEGUNDOS') * SEGUNDO_MS);
  assert.equal(MARGEN_CANDADO_MS, entero(script, 'MARGEN_CANDADO_SEGUNDOS') * SEGUNDO_MS);
});

test('monitor-5: la lista cerrada de nombres de rol del esquema es la de nombres visibles del recolector (NOMBRE_ROL), en su orden', () => {
  assert.deepEqual([...LISTAS_MONITOR.nombre_rol], Object.values(NOMBRE_ROL));
  assert.equal(new Set(LISTAS_MONITOR.nombre_rol).size, LISTAS_MONITOR.nombre_rol.length, 'sin nombres repetidos');
});

test('monitor-5: el tope de la lista de roles que trabajan alcanza para todos los roles, y la ventana de etapa y la serie de tokens son de una hora', () => {
  assert.ok(MONITOR_TRABAJANDO_ROLES_MAX >= Object.keys(NOMBRE_ROL).length, 'el tope no deja fuera a ningún rol');
  assert.equal(ETAPA_VIGENTE_MIN, HORA_MS / MINUTO_MS);
  assert.equal(TOKENS_MINUTOS, HORA_MS / MINUTO_MS);
});
