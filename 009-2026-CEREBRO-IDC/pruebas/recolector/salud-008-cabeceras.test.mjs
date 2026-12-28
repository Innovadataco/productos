// Monitor 5 · revisión de seguridad B-2: la petición de salud acota también las CABECERAS de la respuesta (`maxHeaderSize`), no solo el cuerpo.
// Con un `request` falso: ningún paquete sale a la red. Host `.example`, versión inventada.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { pedirHttps, SALUD_008_MAX_BYTES, SALUD_008_MAX_CABECERAS } from '../../recolector/salud-008.mjs';

const HOST = 'salud.host-inventado.example';
const KIB = 1024;
const TOPE_ESPERADO = 4 * KIB;
const CUERPO = Buffer.from(JSON.stringify({ version: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678' }), 'utf8');

/** Un `request` falso que anota las opciones y responde 200 con un JSON. */
function peticionVista() {
  const visto = { opciones: null };
  const request = (opciones, alResponder) => {
    visto.opciones = opciones;
    const req = new EventEmitter();
    req.destroy = () => {};
    req.end = () => setImmediate(() => {
      const res = new EventEmitter();
      Object.assign(res, { statusCode: 200, headers: { 'content-type': 'application/json' }, destroy: () => {} });
      alResponder(res);
      res.emit('data', CUERPO);
      res.emit('end');
    });
    return req;
  };
  return { request, visto };
}
const pedir = (falsa) => pedirHttps({ host: HOST, ruta: '/api/x', maxBytes: SALUD_008_MAX_BYTES, signal: new AbortController().signal, resolver: async () => [{ address: '9.9.9.9', family: 4 }], request: falsa.request });

test('la constante del tope de cabeceras es 4 KiB, un entero seguro y menor que el valor por omisión de Node (16 KiB)', () => {
  assert.equal(SALUD_008_MAX_CABECERAS, TOPE_ESPERADO);
  assert.ok(Number.isSafeInteger(SALUD_008_MAX_CABECERAS) && SALUD_008_MAX_CABECERAS < 16 * KIB);
});

test('pedirHttps pasa maxHeaderSize = SALUD_008_MAX_CABECERAS a la petición y la consulta buena sigue funcionando', async () => {
  const falsa = peticionVista();
  const r = await pedir(falsa);
  assert.equal(falsa.visto.opciones.maxHeaderSize, SALUD_008_MAX_CABECERAS);
  assert.equal(r.status, 200);
});
