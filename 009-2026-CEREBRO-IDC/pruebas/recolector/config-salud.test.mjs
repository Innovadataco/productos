// Monitor 5 · la opcion `--salud-008 <url>`: opcional, una sola vez, una URL https con nombre de host (nunca una IP, sin credenciales,
// sin query ni fragmento). Una invalida es error de configuracion SIN repetir el valor (como `--nombre-dueno`). Hosts `.example`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { OPCIONES, SALIDAS, leerConfig } from '../../recolector/config.mjs';
import { ejecutar } from '../../recolector/principal.mjs';

const HOST = 'salud.host-inventado.example';
const URL_BUENA = `https://${HOST}/api/estado-inventado`;
const base = () => OPCIONES.flatMap((o) => [o, `/ruta/inventada${o}`]);
const FALLA = { ok: false, codigo: 'CONFIG' };
const MALAS = [
  `http://${HOST}/api`, `https://${HOST}:8443/api`, 'https://203.0.113.9/api', 'https://[2001:db8::1]/api', 'https://localhost/api',
  `https://usuario:clave-inventada@${HOST}/api`, `https://${HOST}/api?clave=inventada`, `https://${HOST}/api#inventado`, `https://${HOST}/a b`,
  '', 'salud.host-inventado.example/api', `HTTPS://${HOST}/api `,
];

test('config: --salud-008 es opcional y no cambia la lista cerrada de once opciones', () => {
  assert.equal(OPCIONES.length, 11);
  assert.equal(OPCIONES.includes('--salud-008'), false);
  const r = leerConfig(base());
  assert.equal(r.ok, true);
  assert.equal(r.valor.salud008, null, 'sin la opcion no hay consulta');
});

test('config: --salud-008 con una URL valida llega a la configuracion tal cual, en cualquier posicion', () => {
  const alFinal = leerConfig([...base(), '--salud-008', URL_BUENA]);
  const alInicio = leerConfig(['--salud-008', URL_BUENA, ...base()]);
  for (const r of [alFinal, alInicio]) {
    assert.equal(r.ok, true);
    assert.equal(r.valor.salud008, URL_BUENA);
    assert.ok(Object.isFrozen(r.valor));
  }
  assert.equal(leerConfig([...base(), '--salud-008', `https://${HOST}:443/api`]).ok, true);
});

test('config: --salud-008 repetida, sin valor o con una URL invalida es CONFIG', () => {
  assert.deepEqual({ ...leerConfig([...base(), '--salud-008', URL_BUENA, '--salud-008', URL_BUENA]) }, FALLA);
  assert.deepEqual({ ...leerConfig([...base(), '--salud-008']) }, FALLA);
  for (const mala of MALAS) assert.deepEqual({ ...leerConfig([...base(), '--salud-008', mala]) }, FALLA, mala);
});

test('config: el rechazo de una URL invalida no repite el valor en ningun lado', () => {
  for (const mala of MALAS.filter((m) => m.length > 3)) {
    const salida = JSON.stringify(leerConfig([...base(), '--salud-008', mala]));
    assert.equal(salida.includes(mala), false);
    assert.equal(salida.includes('clave-inventada'), false);
  }
});

test('config: --salud-008 no se confunde con una opcion de ruta (una ruta absoluta no es una URL)', () => {
  assert.deepEqual({ ...leerConfig([...base(), '--salud-008', '/ruta/inventada/salud']) }, FALLA);
});

test('principal: con --salud-008 invalida el proceso sale con 20 (CONFIG), sin escribir nada y sin llamar a nada', async () => {
  const escritas = [];
  let validadorCargado = 0;
  const codigo = await ejecutar([...base(), '--salud-008', `http://${HOST}/api?x=1`], {
    escribir: (l) => escritas.push(l), cargarValidador: async () => { validadorCargado += 1; return {}; },
  });
  assert.equal(codigo, SALIDAS.CONFIG);
  assert.equal(SALIDAS.CONFIG, 20);
  assert.deepEqual(escritas, []);
  assert.equal(validadorCargado, 0);
});
