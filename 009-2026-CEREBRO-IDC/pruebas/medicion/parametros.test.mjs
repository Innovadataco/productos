// Parametros de la medicion: por omision N=15, M=15 min, R=20; todo se puede cambiar; lo invalido se rechaza con un
// mensaje fijo que nombra la opcion pero nunca el valor.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { leerParametros } from '../../scripts/medicion/parametros.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ_009 = path.resolve(AQUI, '../..');
const SALIDA = path.join(os.tmpdir(), 'resultados-inventados');
const leer = (...extra) => leerParametros(['--salida', SALIDA, ...extra]);

test('leerParametros: por omision N=15 corridas cada 60 s, M=15 min, R=20, y las tasas del plan (2 s, 5 min, 10 min)', () => {
  const r = leer();
  assert.equal(r.ok, true);
  const p = r.valor;
  assert.equal(p.corridas, 15);
  assert.equal(p.intervaloS, 60);
  assert.equal(p.residenteS, 15 * 60);
  assert.equal(p.muestreoS, 60);
  assert.equal(p.repeticiones, 20);
  assert.deepEqual(p.tasas, { transcripcionS: 2, bandejaS: 300, commitS: 600 });
  assert.equal(p.transcripciones, 100);
  assert.equal(p.bytesPorTranscripcion, 15 * 1024 * 1024);
  assert.equal(p.commits, 300);
  assert.deepEqual(p.fases, [1, 2, 3, 4]);
  assert.equal(p.salida, SALIDA);
  assert.equal(p.tmp, null);
});

test('leerParametros: cada opcion cambia solo lo suyo (minutos del residente y del arnes se convierten a segundos)', () => {
  const r = leer('--corridas', '2', '--intervalo-s', '1', '--residente-min', '0.1', '--arnes-min', '0.05', '--repeticiones', '3', '--pausa-rep-s', '0.5',
    '--transcripciones', '4', '--mib-por-transcripcion', '0.5', '--commits', '20', '--commits-bandeja', '5', '--commits-repos', '4',
    '--cambio-transcripcion-s', '0.5', '--cambio-bandeja-s', '2', '--cambio-commit-s', '3', '--fases', '2,4', '--muestreo-s', '1');
  assert.equal(r.ok, true);
  const p = r.valor;
  assert.deepEqual([p.corridas, p.intervaloS, p.residenteS, p.arnesS, p.repeticiones, p.pausaRepS], [2, 1, 6, 3, 3, 0.5]);
  assert.deepEqual([p.transcripciones, p.bytesPorTranscripcion, p.commits, p.commitsBandeja, p.commitsRepos], [4, 524288, 20, 5, 4]);
  assert.deepEqual(p.tasas, { transcripcionS: 0.5, bandejaS: 2, commitS: 3 });
  assert.deepEqual(p.fases, [2, 4]);
  assert.equal(p.muestreoS, 1);
});

test('leerParametros: una tasa en 0 apaga ese cambio, y --tmp se acepta si es absoluta', () => {
  const r = leer('--cambio-bandeja-s', '0', '--tmp', os.tmpdir());
  assert.equal(r.ok, true);
  assert.equal(r.valor.tasas.bandejaS, 0);
  assert.equal(r.valor.tmp, os.tmpdir());
});

const INVALIDOS = [
  ['sin --salida', []],
  ['--salida relativa', ['--salida', 'resultados']],
  ['--salida dentro del repo', ['--salida', path.join(RAIZ_009, 'resultados')]],
  ['--salida con ..', ['--salida', `${SALIDA}/../otra`]],
  ['numero de argumentos impar', ['--salida', SALIDA, '--corridas']],
  ['opcion desconocida', ['--salida', SALIDA, '--rapido', '1']],
  ['opcion repetida', ['--salida', SALIDA, '--corridas', '2', '--corridas', '3']],
  ['corridas en 0', ['--salida', SALIDA, '--corridas', '0']],
  ['corridas fraccionarias', ['--salida', SALIDA, '--corridas', '1.5']],
  ['corridas no numericas', ['--salida', SALIDA, '--corridas', 'muchas']],
  ['repeticiones negativas', ['--salida', SALIDA, '--repeticiones', '-1']],
  ['intervalo infinito', ['--salida', SALIDA, '--intervalo-s', 'Infinity']],
  ['tasa negativa', ['--salida', SALIDA, '--cambio-commit-s', '-1']],
  ['fase inexistente', ['--salida', SALIDA, '--fases', '1,5']],
  ['fases vacias', ['--salida', SALIDA, '--fases', '']],
  ['commits-bandeja mayor que commits', ['--salida', SALIDA, '--commits', '10', '--commits-bandeja', '11']],
  ['--tmp relativa', ['--salida', SALIDA, '--tmp', 'tmp']],
];

for (const [nombre, argv] of INVALIDOS) {
  test(`leerParametros: rechaza ${nombre}`, () => {
    const r = leerParametros(argv);
    assert.equal(r.ok, false);
    assert.match(r.error, /^[a-z0-9 \-:.,()]+$/i, 'mensaje fijo, sin el valor');
    assert.equal(r.error.includes(SALIDA), false);
    assert.equal(r.error.includes('muchas'), false);
  });
}

test('leerParametros: acepta argv que no es lista como invalido, sin lanzar', () => {
  assert.equal(leerParametros(undefined).ok, false);
  assert.equal(leerParametros('--salida').ok, false);
});
