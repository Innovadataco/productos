// Alertas de consumo anormal (MONITOR-CONTRATO.md v0.6): total de un rol en una hora ≥ N × su promedio por hora de las 168 h anteriores
// (solo horas con consumo, base de al menos 6 horas). Cálculo puro sobre totales por hora inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import { calcularAlertas, claveHora, textoHora, HORAS_BASE_MIN } from '../../recolector/tokens-alertas.mjs';

const AHORA = claveHora(2026, 12, 17, 23);
/** Totales por hora de un rol: `[[horasAntes, total], ...]` respecto de AHORA. */
const horasDe = (pares) => new Map(pares.map(([antes, total]) => [AHORA - antes, total]));
const seisHoras = (total = 100, desde = 1) => Array.from({ length: HORAS_BASE_MIN }, (_, i) => [desde + i, total]);
const calcular = (porRol, umbral = 5) => calcularAlertas({ horas: new Map(Object.entries(porRol)), ahoraClave: AHORA, umbral });

test('la clave de hora y su texto son de ida y vuelta (AAAA-MM-DDTHH, hora de Bogotá)', () => {
  assert.equal(textoHora(AHORA), '2026-12-17T23');
  assert.equal(textoHora(claveHora(2027, 1, 1, 0)), '2027-01-01T00');
  assert.equal(claveHora(2026, 12, 18, 0) - AHORA, 1);
});

test('dispara con N = 5 en el límite y no con 4,9×', () => {
  const dispara = calcular({ lider: horasDe([...seisHoras(100), [0, 500]]) });
  assert.deepEqual(dispara.alertas, [{ rol: 'lider', hora: '2026-12-17T23', veces: 5, tokens: 500, promedio: 100 }]);
  assert.deepEqual(calcular({ lider: horasDe([...seisHoras(100), [0, 490]]) }).alertas, []);
});

test('la condición usa el promedio sin redondear; veces sale con un decimal y promedio entero', () => {
  const base = [[1, 100], [2, 100], [3, 100], [4, 100], [5, 100], [6, 101]]; // promedio 100,1667
  assert.deepEqual(calcular({ lider: horasDe([...base, [0, 500]]) }).alertas, [], '500 / 100,1667 = 4,9917: no dispara');
  const a = calcular({ lider: horasDe([...base, [0, 501]]) }).alertas[0];
  assert.deepEqual({ veces: a.veces, promedio: a.promedio, tokens: a.tokens }, { veces: 5, promedio: 100, tokens: 501 });
  assert.equal(calcular({ lider: horasDe([...seisHoras(100), [0, 523]]) }).alertas[0].veces, 5.2);
});

test('hacen falta al menos 6 horas de base: con 5 no se dispara y el rol queda en sin_base', () => {
  const r = calcular({ lider: horasDe([...seisHoras(100).slice(0, 5), [0, 9000]]) });
  assert.deepEqual(r.alertas, []);
  assert.deepEqual(r.sinBase, ['lider']);
});

test('el promedio cuenta solo las horas con consumo: los huecos no lo diluyen', () => {
  const conHuecos = [[1, 100], [10, 100], [30, 100], [50, 100], [80, 100], [120, 100], [0, 500]];
  assert.equal(calcular({ lider: horasDe(conHuecos) }).alertas.length, 1);
});

test('la base es la ventana móvil de 168 horas anteriores a la hora evaluada: lo más viejo no cuenta', () => {
  const viejas = Array.from({ length: 6 }, (_, i) => [169 + i, 100]); // fuera de las 168 h
  assert.deepEqual(calcular({ lider: horasDe([...viejas, [0, 5000]]) }).alertas, []);
  const justo = Array.from({ length: 6 }, (_, i) => [162 + i, 100]); // 162 a 167 horas antes: dentro
  assert.equal(calcular({ lider: horasDe([...justo, [0, 5000]]) }).alertas.length, 1);
});

test('la alerta puede ser de una hora ya cerrada de los últimos 7 días, no de una más vieja', () => {
  const baseVieja = Array.from({ length: 6 }, (_, i) => [101 + i, 100]);
  const r = calcular({ lider: horasDe([...baseVieja, [100, 700], [300, 9000]]) });
  assert.deepEqual(r.alertas.map((a) => a.hora), [textoHora(AHORA - 100)]);
});

test('un umbral mayor no dispara; cada rol se evalúa con su propia base; sin repetir alerta por (rol, hora)', () => {
  const datos = { lider: horasDe([...seisHoras(100), [0, 500]]), fabrica_pi: horasDe([...seisHoras(1000), [0, 2000]]) };
  assert.equal(calcular(datos, 6).alertas.length, 0);
  assert.deepEqual(calcular(datos, 5).alertas.map((a) => a.rol), ['lider']);
  assert.equal(calcular(datos, 2).alertas.length, 2);
  const unicas = new Set(calcular(datos, 2).alertas.map((a) => `${a.rol}|${a.hora}`));
  assert.equal(unicas.size, 2);
});

test('sin_base: roles con consumo en los últimos 7 días y menos de 6 horas de base, sin los que ya tienen alerta, en orden de lista', () => {
  const r = calcular({
    otras: horasDe([[0, 10]]), lider: horasDe([...seisHoras(100), [0, 600]]), fabrica_pi: horasDe(seisHoras(50)), desarrollo_pi: horasDe([[1, 5], [2, 5]]),
    ceo_idc: horasDe([[300, 8]]),
  });
  assert.deepEqual(r.alertas.map((a) => a.rol), ['lider']);
  assert.deepEqual(r.sinBase, ['desarrollo_pi', 'otras'], 'ceo_idc no consumió en 7 días; fabrica_pi tiene base');
});

test('sin ningún rol con consumo no hay alertas ni sin_base', () => {
  assert.deepEqual(calcular({}), { alertas: [], sinBase: [] });
});

test('orden: las alertas más recientes primero y, a igual hora, por la lista de roles', () => {
  const base = seisHoras(100, 3);
  const r = calcular({ desarrollo_pi: horasDe([...base, [2, 800]]), fabrica_pi: horasDe([...base, [1, 900]]), lider: horasDe([...base, [1, 800]]) }, 5);
  assert.deepEqual(r.alertas.map((a) => [a.rol, a.hora]), [['lider', textoHora(AHORA - 1)], ['fabrica_pi', textoHora(AHORA - 1)], ['desarrollo_pi', textoHora(AHORA - 2)]]);
});

test('el borde de la ventana: la hora de hace 168 h es base, la de hace 169 h no', () => {
  const cinco = [[1, 100], [2, 100], [3, 100], [4, 100], [5, 100]];
  assert.equal(calcular({ lider: horasDe([...cinco, [168, 100], [0, 500]]) }).alertas.length, 1, 'con la de 168 h son 6 horas de base');
  const sin = calcular({ lider: horasDe([...cinco, [169, 100], [0, 500]]) });
  assert.deepEqual(sin.alertas, [], 'la de 169 h queda fuera: solo 5 horas de base');
  assert.deepEqual(sin.sinBase, ['lider']);
});

test('un rol con alerta NO va en sin_base aunque su base de 168 h anteriores sea corta', () => {
  const r = calcular({ lider: horasDe([...seisHoras(100, 1), [0, 500]]), fabrica_pi: horasDe([[0, 7], [1, 7]]) });
  assert.deepEqual(r.alertas.map((a) => a.rol), ['lider']);
  assert.deepEqual(r.sinBase, ['fabrica_pi']);
  const corta = calcular({ lider: horasDe([...seisHoras(100, 1).slice(0, 5), [0, 500]]) });
  assert.deepEqual([corta.alertas, corta.sinBase], [[], ['lider']]);
});

test('las alertas se recortan a las 300 más recientes (el validador rechaza más de 300 eventos)', () => {
  const horas = new Map();
  const roles = ['lider', 'ceo_idc', 'fabrica_pi', 'fabrica_inv', 'fabrica_cerebro', 'desarrollo_pi'];
  for (const rol of roles) {
    const delRol = new Map();
    for (let h = 0; h < 7 * 24; h += 1) delRol.set(AHORA - h, h % 2 === 0 ? 3 * 2 ** 10 : 1);
    horas.set(rol, delRol);
  }
  const r = calcularAlertas({ horas, ahoraClave: AHORA, umbral: 2 });
  assert.ok(r.alertas.length <= 300);
  assert.equal(r.alertas.length, 300, 'hay más de 300 y se quedan 300');
  assert.equal(r.alertas[0].hora, '2026-12-17T23', 'las más recientes primero');
});

test('un rol con una alerta en los 7 días no va en sin_base aunque ahora tenga menos de 6 horas de base reciente', () => {
  // la alerta es de hace 100 h; su base son 6 horas de hace 170 a 175 h, que ya salieron de la ventana de «ahora»
  const r = calcular({ lider: horasDe([[100, 600], ...Array.from({ length: 6 }, (_, i) => [170 + i, 100])]) });
  assert.deepEqual(r.alertas.map((a) => a.hora), [textoHora(AHORA - 100)]);
  assert.deepEqual(r.sinBase, []);
});
