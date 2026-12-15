import test from 'node:test';
import assert from 'node:assert/strict';
import { crearBucle } from '../../recolector/bucle.mjs';
import { ANTIRREBOTE_MS, INTERVALO_MINIMO_MS, AVISO_REPETIR_MS } from '../../recolector/constantes.mjs';
import { SALIDAS, DESTINO } from '../../recolector/config.mjs';
import { crearRelojFalso } from './apoyo/reloj-falso.mjs';
import { T0, OK, FALLA_FUENTE, montar, arrancar } from './apoyo/montaje-bucle.mjs';

test('bucle: fuente ausente no tumba el bucle y avisa con la linea fija, una sola vez', async () => {
  const m = montar();
  m.guion.resultado = () => FALLA_FUENTE;
  await arrancar(m);
  assert.deepEqual(m.registro.avisos, ['aviso: foto no entregada · paso 1 · FUENTE']);
  for (let i = 0; i < 5; i += 1) {
    await m.tiempo.avanzar(INTERVALO_MINIMO_MS);
    m.bucle.disparar();
    await m.tiempo.avanzar(INTERVALO_MINIMO_MS);
  }
  assert.ok(m.registro.corridas.length > 3, 'el bucle sigue corriendo');
  assert.equal(m.registro.avisos.length, 1, 'mismo codigo dentro del minuto: no se repite');
  assert.equal(m.bucle.estado().detenido, false);
});

test('bucle: el mismo aviso se repite como mucho una vez por minuto', async () => {
  const m = montar();
  m.guion.resultado = () => FALLA_FUENTE;
  await arrancar(m);
  await m.tiempo.avanzar(AVISO_REPETIR_MS - 1);
  assert.equal(m.registro.avisos.length, 1);
  m.bucle.disparar();
  await m.tiempo.avanzar(ANTIRREBOTE_MS + INTERVALO_MINIMO_MS);
  assert.equal(m.registro.avisos.length, 2);
});

test('bucle: un codigo distinto avisa de inmediato y un exito reinicia la cuenta', async () => {
  const m = montar();
  m.guion.resultado = () => FALLA_FUENTE;
  await arrancar(m);
  m.guion.resultado = () => ({ ok: false, paso: 2, codigo: 'ESQUEMA', salida: SALIDAS.ESQUEMA_RECHAZA });
  await m.tiempo.avanzar(INTERVALO_MINIMO_MS);
  m.bucle.disparar();
  await m.tiempo.avanzar(ANTIRREBOTE_MS);
  assert.deepEqual(m.registro.avisos, ['aviso: foto no entregada · paso 1 · FUENTE', 'aviso: foto no entregada · paso 2 · ESQUEMA']);
  m.guion.resultado = () => OK;
  await m.tiempo.avanzar(INTERVALO_MINIMO_MS);
  m.bucle.disparar();
  await m.tiempo.avanzar(ANTIRREBOTE_MS);
  m.guion.resultado = () => FALLA_FUENTE;
  await m.tiempo.avanzar(INTERVALO_MINIMO_MS);
  m.bucle.disparar();
  await m.tiempo.avanzar(ANTIRREBOTE_MS);
  assert.equal(m.registro.avisos.length, 3);
  assert.equal(m.registro.avisos[2], 'aviso: foto no entregada · paso 1 · FUENTE');
});

test('bucle: el paso y el codigo del aviso salen de la tabla DESTINO de config.mjs, para cada salida', async () => {
  for (const [salida, destino] of Object.entries(DESTINO)) {
    const m = montar();
    m.guion.resultado = () => ({ ok: false, paso: 9, codigo: 'NO-SE-USA', salida: Number(salida) });
    await arrancar(m);
    assert.deepEqual(m.registro.avisos, [`aviso: foto no entregada · paso ${destino.paso} · ${destino.codigo}`], salida);
  }
});

test('bucle: una salida desconocida es paso 0 · CAIDA y el aviso no lleva ningun valor', async () => {
  const m = montar();
  m.guion.resultado = () => ({ ok: false, paso: 1, codigo: 'FUENTE', salida: 999, detalle: 'VALOR-SECRETO' });
  await arrancar(m);
  assert.deepEqual(m.registro.avisos, ['aviso: foto no entregada · paso 0 · CAIDA']);
});

test('bucle: si recolectar lanza, no tumba el bucle y el aviso es fijo y sin el texto del error', async () => {
  const m = montar();
  m.guion.lanza = true;
  await arrancar(m);
  assert.deepEqual(m.registro.avisos, ['aviso: foto no entregada · paso 0 · CAIDA']);
  assert.ok(!m.registro.avisos.join('').includes('VALOR-SECRETO'));
  m.guion.lanza = false;
  await m.tiempo.avanzar(10 * 1000);
  m.bucle.disparar();
  await m.tiempo.avanzar(ANTIRREBOTE_MS);
  assert.equal(m.registro.escrituras.length, 1, 'el bucle sigue vivo y entrega');
});

test('bucle: si avisar lanza, el bucle sigue', async () => {
  const tiempo = crearRelojFalso(T0);
  let corridas = 0;
  const bucle = crearBucle({
    recolectar: async () => { corridas += 1; return FALLA_FUENTE; },
    entregar: async () => OK,
    reloj: tiempo.reloj,
    programar: tiempo.programar,
    avisar: () => { throw new Error('boom'); },
    marcarSucias: () => {},
  });
  bucle.iniciar();
  await tiempo.avanzar(0);
  bucle.disparar();
  await tiempo.avanzar(INTERVALO_MINIMO_MS);
  assert.equal(corridas, 2);
});
