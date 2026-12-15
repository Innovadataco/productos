// Informe de la medicion: las medidas que entran al veredicto salen de los resultados de cada fase, y cada fase y el
// veredicto se imprimen en una linea fija en espanol. Todo con numeros inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import { medidasParaVeredicto, lineaDeFase, lineasDeVeredicto } from '../../scripts/medicion/informe.mjs';
import { veredicto } from '../../scripts/medicion/calculos.mjs';

const MIB = 1024 * 1024;
const RESULTADOS = {
  recolectar: {
    reposo: { fase: 1, escenario: 'recolectar-reposo', cpuSPorHora: 40, corridas: 15, intervaloS: 60, rssMaxBytes: 90 * MIB, fallidas: 0, realMedianaS: 1.9, realMaximoS: 2.4 },
    cambios: { fase: 1, escenario: 'recolectar-cambios', cpuSPorHora: 45, corridas: 15, intervaloS: 60, rssMaxBytes: 95 * MIB, fallidas: 1, realMedianaS: 2.1, realMaximoS: 3 },
  },
  residente: {
    reposo: { fase: 2, escenario: 'residente-reposo', cpuSPorHora: 3, duracionS: 900, rssMaxBytes: 120 * MIB, pendienteMbH: 0.4, bytesPorHora: 2000, avisos: 0, codigo: 0 },
    cambios: { fase: 2, escenario: 'residente-cambios', cpuSPorHora: 30, duracionS: 900, rssMaxBytes: 130 * MIB, pendienteMbH: null, bytesPorHora: 5 * MIB, avisos: 2, codigo: 0 },
  },
  arnes: { cambios: { fase: 3, escenario: 'arnes-cambios', duracionS: 180, corridasPorMin: 12.34, releidasPorCorrida: 3.456, lecturasPorFuente: { estado: 10, bandeja: 3 } } },
  puntaAPunta: { fase: 4, repeticiones: 20, recibidas: 20, perdidas: 0, medianaMs: 312, maximoMs: 540, criterioMs: 540 },
};

test('medidasParaVeredicto: toma CPU y pendiente por escenario y el maximo de punta a punta; lo que falta queda sin dato', () => {
  const m = medidasParaVeredicto(RESULTADOS);
  assert.deepEqual(m.reposo, { residenteCpuH: 3, recolectarCpuH: 40, residentePendienteMbH: 0.4 });
  assert.deepEqual(m.cambios, { residenteCpuH: 30, recolectarCpuH: 45, residentePendienteMbH: null });
  assert.equal(m.puntaAPuntaMaxMs, 540);
  const parcial = medidasParaVeredicto({ residente: { reposo: RESULTADOS.residente.reposo } });
  assert.equal(parcial.reposo.recolectarCpuH, null);
  assert.equal(parcial.puntaAPuntaMaxMs, null);
  assert.equal(medidasParaVeredicto({}).cambios.residenteCpuH, null);
  assert.equal(veredicto(medidasParaVeredicto(RESULTADOS)).aceptado, null, 'la pendiente de cambios no se pudo medir: inconcluso');
});

test('lineaDeFase: cada fase se resume en una linea con sus cifras y nada de rutas', () => {
  const f1 = lineaDeFase(RESULTADOS.recolectar.cambios);
  assert.match(f1, /^fase 1 · recolectar\.sh · con cambios · 15 corridas cada 60 s · CPU 45\.0 s\/h · RSS máx 95\.0 MiB · corrida mediana 2\.10 s \(máx 3\.00 s\) · fallidas 1$/);
  const f2 = lineaDeFase(RESULTADOS.residente.reposo);
  assert.match(f2, /^fase 2 · residente · reposo · 15\.0 min · CPU 3\.0 s\/h · RSS máx 120\.0 MiB · pendiente RSS 0\.4 MiB\/h · cliente SSE 2\.0 KiB\/h · avisos 0 · salida 0$/);
  assert.match(lineaDeFase(RESULTADOS.residente.cambios), /pendiente RSS sin dato · cliente SSE 5\.0 MiB\/h/);
  const f3 = lineaDeFase(RESULTADOS.arnes.cambios);
  assert.match(f3, /^fase 3 · arnés · con cambios · 3\.0 min · 12\.3 corridas\/min · 3\.46 fuentes releídas por corrida$/);
  const f4 = lineaDeFase(RESULTADOS.puntaAPunta);
  assert.match(f4, /^fase 4 · punta a punta · 20 repeticiones · mediana 312 ms · máx 540 ms · perdidas 0$/);
  for (const l of [f1, f2, f3, f4]) assert.equal(l.includes('/'), l.includes('s/h') || l.includes('/min') || l.includes('/h'), 'solo las barras de las unidades');
});

test('lineasDeVeredicto: titulo ACEPTADO / NO ACEPTADO / INCONCLUSO y una linea por criterio con su valor y su referencia', () => {
  const bueno = veredicto({ reposo: { residenteCpuH: 3, recolectarCpuH: 40, residentePendienteMbH: 0.4 }, cambios: { residenteCpuH: 30, recolectarCpuH: 45, residentePendienteMbH: 1 }, puntaAPuntaMaxMs: 540 });
  const l = lineasDeVeredicto(bueno);
  assert.equal(l[0], 'VEREDICTO · ACEPTADO');
  assert.equal(l.length, 6);
  assert.equal(l[1], '  CPU_REPOSO · cumple · residente 3.0 s/h <= recolectar.sh 40.0 s/h');
  assert.match(l[3], /^  RSS_REPOSO · cumple · pendiente 0\.4 MiB\/h <= 20\.0 MiB\/h$/);
  assert.match(l[5], /^  PUNTA_A_PUNTA · cumple · 540 ms < 5000 ms$/);
  const malo = lineasDeVeredicto(veredicto({ ...{ reposo: { residenteCpuH: 99, recolectarCpuH: 40, residentePendienteMbH: 0 } }, puntaAPuntaMaxMs: 9000 }));
  assert.equal(malo[0], 'VEREDICTO · NO ACEPTADO');
  assert.match(malo[1], /NO cumple/);
  assert.equal(lineasDeVeredicto(veredicto({}))[0], 'VEREDICTO · INCONCLUSO');
  assert.match(lineasDeVeredicto(veredicto({}))[1], /sin dato/);
});
