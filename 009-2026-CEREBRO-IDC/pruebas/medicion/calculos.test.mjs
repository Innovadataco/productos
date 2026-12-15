// Calculos puros de la medicion: salida de `/usr/bin/time -l` (macOS) y de `time -v` (GNU, Linux), pendiente de RSS,
// mediana, maximo, CPU por hora y el veredicto de aceptacion. Todo con textos y numeros inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  leerTimeL, pendienteRss, mediana, maximo, cpuSPorHora, veredicto, UMBRALES,
} from '../../scripts/medicion/calculos.mjs';

const SALIDA_TIME = `aviso: foto no entregada · paso 1 · FUENTE
        2.50 real         1.20 user         0.30 sys
            43761664  maximum resident set size
                   0  average shared memory size
               12541  page reclaims
             1114424  peak memory footprint
`;

test('leerTimeL: lee real, user, sys y el RSS maximo en bytes, y suma CPU', () => {
  const r = leerTimeL(SALIDA_TIME);
  assert.equal(r.ok, true);
  assert.deepEqual(r.valor, { realS: 2.5, userS: 1.2, sysS: 0.3, cpuS: 1.5, rssMaxBytes: 43761664 });
});

test('leerTimeL: texto ajeno, vacio o sin la linea del RSS no es valido', () => {
  assert.deepEqual(leerTimeL('nada de esto'), { ok: false });
  assert.deepEqual(leerTimeL(''), { ok: false });
  assert.deepEqual(leerTimeL(undefined), { ok: false });
  assert.deepEqual(leerTimeL('        2.50 real         1.20 user         0.30 sys\n'), { ok: false });
});

// Bloque de `time -v` de GNU (Linux). Sin cifras de 4 o mas digitos: el 512 son KiB (GNU) y se espera en bytes.
const KIB = 2 ** 10;
const bloqueGnu = ({ user = '1.20', sys = '0.30', reloj = '0:02.50', rss = '512', salida = '0' } = {}) => [
  '\tCommand being timed: "sh -c ejemplo inventado"',
  `\tUser time (seconds): ${user}`,
  `\tSystem time (seconds): ${sys}`,
  '\tPercent of CPU this job got: 60%',
  `\tElapsed (wall clock) time (h:mm:ss or m:ss): ${reloj}`,
  '\tAverage shared text size (kbytes): 0',
  '\tAverage unshared data size (kbytes): 0',
  `\tMaximum resident set size (kbytes): ${rss}`,
  '\tMajor (requiring I/O) page faults: 0',
  '\tMinor (reclaiming a frame) page faults: 345',
  '\tVoluntary context switches: 12',
  '\tSwaps: 0',
  `\tExit status: ${salida}`,
  '',
].join('\n');

test('leerTimeL (GNU -v): lee real, user, sys y el RSS en kbytes pasado a bytes, con la misma forma que el formato BSD', () => {
  const r = leerTimeL(`aviso: uno\n${bloqueGnu()}`);
  assert.equal(r.ok, true);
  assert.deepEqual(r.valor, { realS: 2.5, userS: 1.2, sysS: 0.3, cpuS: 1.5, rssMaxBytes: 512 * KIB });
  assert.deepEqual(Object.keys(r.valor), Object.keys(leerTimeL(SALIDA_TIME).valor));
});

test('leerTimeL (GNU -v): el reloj acepta m:ss.ff y h:mm:ss.ff, y suma minutos y horas', () => {
  assert.equal(leerTimeL(bloqueGnu({ reloj: '1:02.25' })).valor.realS, 62.25);
  assert.equal(leerTimeL(bloqueGnu({ reloj: '1:02:03.50' })).valor.realS, 60 * 60 + 2 * 60 + 3.5);
  assert.equal(leerTimeL(bloqueGnu({ reloj: '0:00.00' })).valor.realS, 0);
  assert.equal(leerTimeL(bloqueGnu({ reloj: '12:05' })).valor.realS, 725);
});

test('leerTimeL (GNU -v): con la linea «Command exited with non-zero status» antes, o salida de error del hijo, sigue leyendo; la ultima medida manda', () => {
  const falso = '\tUser time (seconds): 99\n\tMaximum resident set size (kbytes): 999\n';
  const r = leerTimeL(`${falso}Command exited with non-zero status 3\n${bloqueGnu({ salida: '3' })}`);
  assert.equal(r.ok, true);
  assert.deepEqual(r.valor, { realS: 2.5, userS: 1.2, sysS: 0.3, cpuS: 1.5, rssMaxBytes: 512 * KIB });
});

test('leerTimeL (GNU -v): sin una de las lineas, con un reloj mal formado o con un numero que no lo es, no es valido', () => {
  const sin = (clave) => bloqueGnu().split('\n').filter((l) => !l.includes(clave)).join('\n');
  for (const clave of ['User time', 'System time', 'Elapsed', 'Maximum resident']) assert.deepEqual(leerTimeL(sin(clave)), { ok: false }, clave);
  for (const reloj of ['', '2.50', '1:2:3:4', 'a:bc', '0:-1.00', '0:01.2x']) assert.deepEqual(leerTimeL(bloqueGnu({ reloj })), { ok: false }, reloj);
  assert.deepEqual(leerTimeL(bloqueGnu({ user: 'abc' })), { ok: false });
  assert.deepEqual(leerTimeL(bloqueGnu({ sys: '-1' })), { ok: false });
  assert.deepEqual(leerTimeL(bloqueGnu({ rss: '12.5' })), { ok: false });
  assert.deepEqual(leerTimeL(bloqueGnu({ rss: '' })), { ok: false });
});

test('leerTimeL: con los dos formatos mezclados gana el BSD (el primero que cierra); un bloque GNU no se confunde con texto BSD ajeno', () => {
  assert.deepEqual(leerTimeL(`${SALIDA_TIME}${bloqueGnu()}`), leerTimeL(SALIDA_TIME));
  assert.deepEqual(leerTimeL('Command being timed: "x"\nExit status: 0\n'), { ok: false });
});

test('pendienteRss: una recta de 512 KB por minuto da 30 MiB por hora', () => {
  const muestras = Array.from({ length: 15 }, (_, minuto) => ({ minuto, rssKb: 100000 + 512 * minuto }));
  const r = pendienteRss(muestras);
  assert.equal(r.ok, true);
  assert.ok(Math.abs(r.valor.kbPorMin - 512) < 1e-6);
  assert.ok(Math.abs(r.valor.mbPorHora - 30) < 1e-6);
});

test('pendienteRss: RSS plano da pendiente 0, y el arranque descartado no la inclina', () => {
  const plano = Array.from({ length: 10 }, (_, minuto) => ({ minuto, rssKb: 90000 }));
  assert.equal(pendienteRss(plano).valor.mbPorHora, 0);
  const conArranque = [{ minuto: 0, rssKb: 10000 }, { minuto: 1, rssKb: 50000 }, ...Array.from({ length: 8 }, (_, i) => ({ minuto: i + 2, rssKb: 90000 }))];
  assert.ok(Math.abs(pendienteRss(conArranque, { descartarFraccion: 0.2 }).valor.mbPorHora) < 1e-6);
  assert.ok(pendienteRss(conArranque, { descartarFraccion: 0 }).valor.mbPorHora > 0);
});

test('pendienteRss: con menos de 3 muestras utiles, o minutos repetidos, no hay pendiente', () => {
  assert.deepEqual(pendienteRss([]), { ok: false });
  assert.deepEqual(pendienteRss([{ minuto: 0, rssKb: 1 }, { minuto: 1, rssKb: 2 }]), { ok: false });
  assert.deepEqual(pendienteRss([{ minuto: 1, rssKb: 1 }, { minuto: 1, rssKb: 2 }, { minuto: 1, rssKb: 3 }]), { ok: false });
  assert.deepEqual(pendienteRss('x'), { ok: false });
});

test('mediana y maximo: impar, par, vacio, y no reordenan la lista de entrada', () => {
  const lista = [900, 100, 500];
  assert.equal(mediana(lista), 500);
  assert.deepEqual(lista, [900, 100, 500]);
  assert.equal(mediana([4, 1, 3, 2]), 2.5);
  assert.equal(mediana([]), null);
  assert.equal(maximo(lista), 900);
  assert.equal(maximo([]), null);
  assert.equal(maximo([-3, -1]), -1);
});

test('cpuSPorHora: extrapola user+sys sobre el tiempo de pared a una hora', () => {
  assert.equal(cpuSPorHora({ cpuS: 3, paredS: 900 }), 12);
  assert.equal(cpuSPorHora({ cpuS: 0, paredS: 900 }), 0);
  assert.equal(cpuSPorHora({ cpuS: 3, paredS: 0 }), null);
  assert.equal(cpuSPorHora({ cpuS: Number.NaN, paredS: 10 }), null);
});

const BUENO = {
  reposo: { residenteCpuH: 2, recolectarCpuH: 40, residentePendienteMbH: 0.5 },
  cambios: { residenteCpuH: 30, recolectarCpuH: 45, residentePendienteMbH: 1 },
  puntaAPuntaMaxMs: 2600,
};
const criterio = (v, id) => v.criterios.find((c) => c.id === id);

test('veredicto: todo dentro de lo aceptado -> aceptado, con cinco criterios', () => {
  const v = veredicto(BUENO);
  assert.equal(v.aceptado, true);
  assert.deepEqual(v.criterios.map((c) => c.id), ['CPU_REPOSO', 'CPU_CAMBIOS', 'RSS_REPOSO', 'RSS_CAMBIOS', 'PUNTA_A_PUNTA']);
  assert.ok(v.criterios.every((c) => c.cumple === true));
});

test('veredicto: CPU del residente igual al de recolectar.sh cumple (<=), uno mayor no', () => {
  assert.equal(criterio(veredicto({ ...BUENO, cambios: { ...BUENO.cambios, residenteCpuH: 45 } }), 'CPU_CAMBIOS').cumple, true);
  const mayor = veredicto({ ...BUENO, cambios: { ...BUENO.cambios, residenteCpuH: 45.01 } });
  assert.equal(criterio(mayor, 'CPU_CAMBIOS').cumple, false);
  assert.equal(mayor.aceptado, false);
  assert.equal(criterio(mayor, 'CPU_REPOSO').cumple, true);
});

test('veredicto: la pendiente de RSS se juzga contra el umbral, por escenario', () => {
  assert.equal(UMBRALES.pendienteMbH > 0, true);
  const crece = veredicto({ ...BUENO, reposo: { ...BUENO.reposo, residentePendienteMbH: UMBRALES.pendienteMbH + 1 } });
  assert.equal(criterio(crece, 'RSS_REPOSO').cumple, false);
  assert.equal(criterio(crece, 'RSS_CAMBIOS').cumple, true);
  assert.equal(crece.aceptado, false);
  const justo = veredicto({ ...BUENO, reposo: { ...BUENO.reposo, residentePendienteMbH: UMBRALES.pendienteMbH } });
  assert.equal(criterio(justo, 'RSS_REPOSO').cumple, true);
});

test('veredicto: punta a punta debe ser MENOR de 5 s (5000 ms no cumple, 4999 si)', () => {
  assert.equal(UMBRALES.puntaAPuntaMs, 5000);
  assert.equal(criterio(veredicto({ ...BUENO, puntaAPuntaMaxMs: 4999 }), 'PUNTA_A_PUNTA').cumple, true);
  assert.equal(criterio(veredicto({ ...BUENO, puntaAPuntaMaxMs: 5000 }), 'PUNTA_A_PUNTA').cumple, false);
  assert.equal(veredicto({ ...BUENO, puntaAPuntaMaxMs: 5000 }).aceptado, false);
});

test('veredicto: un dato que falta deja el criterio en null y el total en null (no aceptado a ciegas); un falso manda sobre un null', () => {
  const sinPunta = veredicto({ ...BUENO, puntaAPuntaMaxMs: null });
  assert.equal(criterio(sinPunta, 'PUNTA_A_PUNTA').cumple, null);
  assert.equal(sinPunta.aceptado, null);
  const mezcla = veredicto({ ...BUENO, puntaAPuntaMaxMs: null, reposo: { ...BUENO.reposo, residenteCpuH: 99 } });
  assert.equal(mezcla.aceptado, false);
  assert.equal(veredicto({}).aceptado, null);
  assert.equal(veredicto(undefined).aceptado, null);
});

test('veredicto: no muta la entrada ni los umbrales y acepta umbrales propios', () => {
  const copia = JSON.stringify(BUENO);
  veredicto(BUENO, { pendienteMbH: 0.1, puntaAPuntaMs: 1000 });
  assert.equal(JSON.stringify(BUENO), copia);
  assert.equal(criterio(veredicto(BUENO, { pendienteMbH: 0.1 }), 'RSS_REPOSO').cumple, false);
  assert.equal(criterio(veredicto(BUENO, { puntaAPuntaMs: 2000 }), 'PUNTA_A_PUNTA').cumple, false);
  assert.ok(Object.isFrozen(UMBRALES));
});
