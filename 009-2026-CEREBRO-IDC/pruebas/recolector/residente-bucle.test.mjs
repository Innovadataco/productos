import test from 'node:test';
import assert from 'node:assert/strict';
import { crearBucle } from '../../recolector/bucle.mjs';
import { ANTIRREBOTE_MS, INTERVALO_MINIMO_MS, LATIDO_FOTO_MS, AVISO_REPETIR_MS, MINUTO_MS, HORA_MS, SEGUNDO_MS, TOLERANCIA_LATIDO_MS } from '../../recolector/constantes.mjs';
import { crearRelojFalso } from './apoyo/reloj-falso.mjs';
import { T0, OK, FALLA_FUENTE, FOTO_A, FOTO_B, montar, arrancar } from './apoyo/montaje-bucle.mjs';

test('bucle: las constantes del planificador son las del diseno, escritas como productos', () => {
  assert.equal(ANTIRREBOTE_MS, 200);
  assert.equal(INTERVALO_MINIMO_MS, 2 * 1000);
  assert.equal(LATIDO_FOTO_MS, 60 * 1000);
  assert.equal(AVISO_REPETIR_MS, MINUTO_MS);
});

test('bucle: iniciar hace una primera corrida de inmediato, con la hora del reloj inyectado, y escribe la foto', async () => {
  const m = montar();
  await arrancar(m);
  assert.equal(m.registro.corridas.length, 1);
  assert.equal(m.registro.corridas[0].ahoraMs, T0);
  assert.equal(m.registro.corridas[0].escribio, true);
  assert.equal(m.registro.escrituras.length, 1);
});

test('bucle: un cambio dispara UNA corrida pasado el antirrebote, no antes', async () => {
  const m = montar();
  await arrancar(m);
  await m.tiempo.avanzar(10 * 1000);
  m.bucle.disparar();
  await m.tiempo.avanzar(ANTIRREBOTE_MS - 1);
  assert.equal(m.registro.corridas.length, 1);
  await m.tiempo.avanzar(1);
  assert.equal(m.registro.corridas.length, 2);
});

test('bucle: una rafaga de 50 cambios hace una sola corrida', async () => {
  const m = montar();
  await arrancar(m);
  await m.tiempo.avanzar(10 * 1000);
  for (let i = 0; i < 50; i += 1) m.bucle.disparar();
  await m.tiempo.avanzar(ANTIRREBOTE_MS);
  await m.tiempo.avanzar(INTERVALO_MINIMO_MS);
  assert.equal(m.registro.corridas.length, 2);
});

test('bucle: entre una corrida y la siguiente pasa al menos INTERVALO_MINIMO_MS', async () => {
  const m = montar();
  await arrancar(m);
  await m.tiempo.avanzar(10 * 1000);
  m.bucle.disparar();
  await m.tiempo.avanzar(ANTIRREBOTE_MS);
  assert.equal(m.registro.corridas.length, 2);
  m.bucle.disparar();
  await m.tiempo.avanzar(INTERVALO_MINIMO_MS - 1);
  assert.equal(m.registro.corridas.length, 2);
  await m.tiempo.avanzar(1);
  assert.equal(m.registro.corridas.length, 3);
  assert.equal(m.registro.corridas[2].ahoraMs - m.registro.corridas[1].ahoraMs, INTERVALO_MINIMO_MS);
});

test('bucle: lo que llega durante una corrida deja UNA pendiente y nunca hay dos a la vez', async () => {
  const m = montar();
  await arrancar(m);
  await m.tiempo.avanzar(10 * 1000);
  let soltar;
  m.guion.espera = new Promise((r) => { soltar = r; });
  m.bucle.disparar();
  await m.tiempo.avanzar(ANTIRREBOTE_MS);
  assert.equal(m.bucle.estado().enCurso, true);
  for (let i = 0; i < 20; i += 1) m.bucle.disparar();
  await m.tiempo.avanzar(10 * 1000);
  assert.equal(m.registro.maxEnVuelo, 1);
  assert.equal(m.registro.corridas.length, 1, 'la corrida en vuelo aun no termino');
  assert.equal(m.bucle.estado().pendiente, true);
  m.guion.espera = null;
  soltar();
  await m.tiempo.ceder();
  await m.tiempo.avanzar(INTERVALO_MINIMO_MS);
  assert.equal(m.registro.corridas.length, 3, 'primera + la que estaba en vuelo + UNA pendiente');
  assert.equal(m.registro.maxEnVuelo, 1);
  await m.tiempo.avanzar(10 * 1000);
  assert.equal(m.registro.corridas.length, 3, 'no queda otra pendiente');
});

test('bucle: contenido igual y sin latido no escribe; con el latido SI escribe', async () => {
  const m = montar({ bytes: (ahoraMs) => FOTO_A(`g${ahoraMs}`) });
  await arrancar(m);
  assert.equal(m.registro.escrituras.length, 1);
  await m.tiempo.avanzar(10 * 1000);
  m.bucle.disparar();
  await m.tiempo.avanzar(ANTIRREBOTE_MS);
  assert.equal(m.registro.corridas.length, 2);
  assert.equal(m.registro.corridas[1].escribio, false);
  assert.deepEqual(m.registro.corridas[1].entrega, { ok: true, valor: false });
  assert.equal(m.registro.escrituras.length, 1, 'solo cambio `generada`: no se reescribe');
  await m.tiempo.avanzar(LATIDO_FOTO_MS - 10 * 1000 - ANTIRREBOTE_MS - 1);
  assert.equal(m.registro.escrituras.length, 1);
  await m.tiempo.avanzar(1);
  assert.equal(m.registro.escrituras.length, 2, 'al llegar el minuto se escribe aunque el contenido sea igual');
  assert.equal(m.registro.escrituras[1].ms - m.registro.escrituras[0].ms, LATIDO_FOTO_MS);
});

test('bucle: el latido marca todas las fuentes sucias; una corrida por un cambio no', async () => {
  const m = montar();
  await arrancar(m);
  assert.equal(m.registro.sucias, 0);
  await m.tiempo.avanzar(10 * 1000);
  m.bucle.disparar();
  await m.tiempo.avanzar(ANTIRREBOTE_MS);
  assert.equal(m.registro.sucias, 0);
  await m.tiempo.avanzar(LATIDO_FOTO_MS);
  assert.equal(m.registro.sucias, 1);
});

test('bucle: sin ningun cambio el latido corre solo, cada LATIDO_FOTO_MS', async () => {
  const m = montar();
  await arrancar(m);
  await m.tiempo.avanzar(LATIDO_FOTO_MS * 3);
  assert.equal(m.registro.corridas.length, 4);
  assert.equal(m.registro.escrituras.length, 4);
  assert.deepEqual(m.registro.escrituras.map((e) => e.ms), [0, 1, 2, 3].map((i) => T0 + i * LATIDO_FOTO_MS));
});

test('bucle: un contenido distinto (cambio de estado por reloj) se escribe en la corrida, sin esperar el latido', async () => {
  let estadoB = false;
  const m = montar({ bytes: (ahoraMs) => (estadoB ? FOTO_B(`g${ahoraMs}`) : FOTO_A(`g${ahoraMs}`)) });
  await arrancar(m);
  await m.tiempo.avanzar(10 * 1000);
  estadoB = true;
  m.bucle.disparar();
  await m.tiempo.avanzar(ANTIRREBOTE_MS);
  assert.equal(m.registro.escrituras.length, 2);
  assert.equal(m.registro.corridas[1].escribio, true);
});

test('bucle: bytes que no son JSON de objeto se escriben siempre (huella no calculable = cambio)', async () => {
  const m = montar({ bytes: () => Buffer.from('no es json\n') });
  await arrancar(m);
  await m.tiempo.avanzar(10 * 1000);
  m.bucle.disparar();
  await m.tiempo.avanzar(ANTIRREBOTE_MS);
  assert.equal(m.registro.escrituras.length, 2);
});

test('bucle: si la entrega real falla, la huella no se da por entregada y la siguiente corrida reintenta', async () => {
  const m = montar();
  m.guion.entregaOk = false;
  await arrancar(m);
  assert.equal(m.registro.escrituras.length, 1);
  assert.equal(m.registro.corridas[0].escribio, false);
  m.guion.entregaOk = true;
  await m.tiempo.avanzar(10 * 1000);
  m.bucle.disparar();
  await m.tiempo.avanzar(ANTIRREBOTE_MS);
  assert.equal(m.registro.escrituras.length, 2, 'mismo contenido, pero nunca llego a disco: se escribe');
  assert.equal(m.registro.corridas[1].escribio, true);
});

test('bucle: tras una falla el latido no gira en vacio: la siguiente corrida es un latido despues', async () => {
  const m = montar();
  m.guion.resultado = () => FALLA_FUENTE;
  await arrancar(m);
  await m.tiempo.avanzar(LATIDO_FOTO_MS - 1);
  assert.equal(m.registro.corridas.length, 1);
  await m.tiempo.avanzar(1);
  assert.equal(m.registro.corridas.length, 2);
});

test('bucle: detener cancela los temporizadores, espera la corrida en vuelo y no vuelve a correr', async () => {
  const m = montar();
  await arrancar(m);
  await m.tiempo.avanzar(10 * 1000);
  let soltar;
  m.guion.espera = new Promise((r) => { soltar = r; });
  m.bucle.disparar();
  await m.tiempo.avanzar(ANTIRREBOTE_MS);
  m.bucle.disparar();
  let termino = false;
  const detenido = m.bucle.detener().then(() => { termino = true; });
  await m.tiempo.ceder();
  assert.equal(termino, false, 'detener espera la corrida en vuelo');
  m.guion.espera = null;
  soltar();
  await detenido;
  assert.equal(termino, true);
  const antes = m.registro.corridas.length;
  m.bucle.disparar();
  await m.tiempo.avanzar(LATIDO_FOTO_MS * 2);
  assert.equal(m.registro.corridas.length, antes);
  assert.equal(m.tiempo.activos(), 0);
  assert.equal(m.bucle.estado().detenido, true);
});

test('bucle: detener sin corrida en vuelo termina de inmediato y es idempotente', async () => {
  const m = montar();
  await arrancar(m);
  assert.equal(m.tiempo.activos(), 1, 'el latido esta armado');
  await m.bucle.detener();
  await m.bucle.detener();
  assert.equal(m.tiempo.activos(), 0);
});

test('bucle: dispararlo antes de iniciar no corre nada hasta iniciar', async () => {
  const m = montar();
  m.bucle.disparar();
  await m.tiempo.avanzar(LATIDO_FOTO_MS);
  assert.equal(m.registro.corridas.length, 0);
});

test('bucle: iniciar dos veces no duplica la primera corrida', async () => {
  const m = montar();
  m.bucle.iniciar();
  m.bucle.iniciar();
  await m.tiempo.avanzar(0);
  assert.equal(m.registro.corridas.length, 1);
});

test('bucle: el estado que expone es un objeto congelado con la forma cerrada', async () => {
  const m = montar();
  await arrancar(m);
  const e = m.bucle.estado();
  assert.ok(Object.isFrozen(e));
  assert.deepEqual(Object.keys(e).sort(), ['corridas', 'detenido', 'enCurso', 'pendiente', 'ultimaEntregaMs']);
  assert.equal(e.corridas, 1);
  assert.equal(e.ultimaEntregaMs, T0);
});

test('bucle: una corrida agendada no se retrasa por los cambios que siguen llegando (sin hambruna)', async () => {
  const m = montar();
  await arrancar(m);
  await m.tiempo.avanzar(10 * 1000);
  m.bucle.disparar();
  await m.tiempo.avanzar(ANTIRREBOTE_MS - 50);
  m.bucle.disparar();
  await m.tiempo.avanzar(49);
  assert.equal(m.registro.corridas.length, 1);
  await m.tiempo.avanzar(1);
  assert.equal(m.registro.corridas.length, 2, 'corre a ANTIRREBOTE_MS del primer cambio, no del ultimo');
});

test('bucle: si una corrida falla tras una entrega vieja, el latido cuenta desde la falla y no gira en vacio', async () => {
  const m = montar();
  await arrancar(m);
  await m.tiempo.avanzar(10 * 1000);
  m.guion.resultado = () => FALLA_FUENTE;
  m.bucle.disparar();
  await m.tiempo.avanzar(ANTIRREBOTE_MS);
  assert.equal(m.registro.corridas.length, 2);
  await m.tiempo.avanzar(LATIDO_FOTO_MS - 1);
  assert.equal(m.registro.corridas.length, 2);
  await m.tiempo.avanzar(1);
  assert.equal(m.registro.corridas.length, 3);
});

test('bucle: si marcarSucias lanza en el latido, la corrida sigue y el bucle no se atasca', async () => {
  const tiempo = crearRelojFalso(T0);
  let corridas = 0;
  const bucle = crearBucle({
    recolectar: async () => { corridas += 1; return OK; },
    entregar: async () => OK,
    reloj: tiempo.reloj,
    programar: tiempo.programar,
    avisar: () => {},
    marcarSucias: () => { throw new Error('boom'); },
  });
  bucle.iniciar();
  await tiempo.avanzar(LATIDO_FOTO_MS * 2);
  assert.equal(corridas, 3);
  assert.equal(bucle.estado().enCurso, false);
});

test('bucle: con el reloj de pared hacia atras, el latido ya agendado escribe aunque el contenido sea igual', async () => {
  const m = montar();
  await arrancar(m);
  assert.equal(m.registro.escrituras.length, 1);
  m.tiempo.retroceder(HORA_MS);
  await m.tiempo.avanzar(LATIDO_FOTO_MS);
  assert.equal(m.registro.corridas.length, 2, 'el latido corre a su hora');
  assert.equal(m.registro.escrituras.length, 2, 'ahora < entregaMs cuenta como vencida: se escribe');
});

test('bucle: si el reloj retrocede durante una corrida el latido se agenda a LATIDO_FOTO_MS como mucho', async () => {
  const m = montar();
  await arrancar(m);
  await m.tiempo.avanzar(INTERVALO_MINIMO_MS);
  m.bucle.disparar();
  m.guion.despues = () => { m.tiempo.retroceder(HORA_MS); };
  await m.tiempo.avanzar(ANTIRREBOTE_MS);
  m.guion.despues = null;
  assert.equal(m.registro.corridas.length, 2);
  assert.equal(m.registro.escrituras.length, 1, 'esa corrida no escribio: contenido igual y todavia no vencida');
  await m.tiempo.avanzar(LATIDO_FOTO_MS);
  assert.equal(m.registro.corridas.length, 3, 'el latido no se va una hora mas alla');
  assert.equal(m.registro.escrituras.length, 2);
});

test('bucle: un latido que dispara unos ms antes de lo esperado igual escribe (TOLERANCIA_LATIDO_MS)', async () => {
  const adelanto = TOLERANCIA_LATIDO_MS / 2;
  const m = montar({ adelantoLatidoMs: adelanto });
  await arrancar(m);
  await m.tiempo.avanzar(LATIDO_FOTO_MS - adelanto);
  assert.equal(m.registro.corridas.length, 2, 'el latido corrio antes del minuto exacto');
  assert.equal(m.registro.escrituras.length, 2, 'y la foto se escribio');
  assert.equal(m.registro.escrituras[1].ms - m.registro.escrituras[0].ms, LATIDO_FOTO_MS - adelanto);
});

test('bucle: la tolerancia del latido es acotada: una corrida a mitad del minuto con contenido igual no escribe', async () => {
  assert.ok(TOLERANCIA_LATIDO_MS > 0 && TOLERANCIA_LATIDO_MS < SEGUNDO_MS);
  const m = montar();
  await arrancar(m);
  await m.tiempo.avanzar(LATIDO_FOTO_MS - TOLERANCIA_LATIDO_MS * 4);
  m.bucle.disparar();
  await m.tiempo.avanzar(ANTIRREBOTE_MS);
  assert.equal(m.registro.escrituras.length, 1);
});
