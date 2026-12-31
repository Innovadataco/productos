// Parser del TABLERO · un TABLERO inventado de ~1 MB (el tope del archivo) en muchas formas hostiles se resuelve sin colgar al recolector residente (orden 30-12-C, frente 3).
// En la base, tres de estas formas tardaban MINUTOS (enlace de markdown sin cierre, marcas combinantes con orden invertido, puntuacion antes de «en produccion» en [008]). El tope de tiempo
// es holgado a proposito (la prueba de crecimiento, que NO depende de la velocidad de la maquina, esta en `tablero-costo-lineal.test.mjs`); aqui se exige ademas que la salida siga siendo de
// forma cerrada. Datos inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { parsearTablero, leerTablero, AVISO_TABLERO_TOPE, TOPE_TABLERO_FILAS } from '../../recolector/fuente-tablero.mjs';
import { TOPE_BANDEJA_BYTES, SEGUNDO_MS } from '../../recolector/constantes.mjs';
import { RE_FASE, RE_SIGUIENTE } from '../../sitio/esquema/monitor-esquema.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { AHORA, CABECERA, KIB, tablerosHostiles } from './apoyo/tablero-hostil.mjs';

const TOPE_TIEMPO_MS = 5 * SEGUNDO_MS;
const TOPE_TITULO = 60;
/** Un poco menos que el tope del archivo, para que el TABLERO quepa en `leerTablero`. */
const UN_MB = TOPE_BANDEJA_BYTES - 6 * KIB - 7;

const formas = tablerosHostiles(UN_MB);

test('hay formas hostiles de sobra y cada una mide cerca de 1 MB (no se mide una forma trivial)', () => {
  assert.ok(formas.length >= 130, `formas: ${formas.length}`);
  const nombres = new Set(formas.map((f) => f.nombre));
  assert.equal(nombres.size, formas.length, 'nombres unicos');
  for (const f of formas) assert.ok(f.texto.length > UN_MB / 4, `${f.nombre}: ${f.texto.length}`);
  const grandes = formas.filter((f) => f.texto.length >= UN_MB * 0.9).length;
  assert.ok(grandes >= formas.length * 0.7, `${grandes} de ${formas.length} miden ~1 MB`);
});

test('cada TABLERO hostil de ~1 MB se parsea por debajo del tope holgado y da filas de forma cerrada', () => {
  let masLento = { nombre: '', ms: 0 };
  for (const { nombre, texto } of formas) {
    const t0 = performance.now();
    const filas = parsearTablero(texto, { ahoraMs: AHORA });
    const ms = performance.now() - t0;
    if (ms > masLento.ms) masLento = { nombre, ms };
    assert.ok(ms < TOPE_TIEMPO_MS, `${nombre}: ${ms.toFixed(0)} ms`);
    assert.ok(filas.length <= TOPE_TABLERO_FILAS, nombre);
    for (const f of filas) {
      assert.ok(f.titulo.length <= TOPE_TITULO, `${nombre}: titulo`);
      assert.ok(f.fase === null || RE_FASE.test(f.fase), `${nombre}: fase`);
      assert.ok(f.siguiente === null || RE_SIGUIENTE.test(f.siguiente), `${nombre}: siguiente`);
      assert.ok(['EN_CURSO', 'ESPERA', 'EN_PAUSA', 'CERRADO'].includes(f.estado), `${nombre}: estado`);
    }
  }
  console.log(`# peor forma: ${masLento.nombre} ${masLento.ms.toFixed(0)} ms (tope ${TOPE_TIEMPO_MS} ms)`);
});

test('las tres formas que costaban cuadratico, en una celda de ~1 MB: la fila sale igual que con la celda corta (estado, fase, siguiente, hito)', () => {
  const formasCuadraticas = ['['.repeat(UN_MB), '[a]('.repeat(UN_MB / 4), `e${'\u0301'.repeat(UN_MB / 2)}${'\u0316'.repeat(UN_MB / 2)}`];
  for (const celda of formasCuadraticas) {
    // la celda hostil va DESPUES de las que importan (Bloqueo): la fila sale entera
    const t0 = performance.now();
    const despues = parsearTablero(`${CABECERA}| IDC | [009] Cerebro inventado | Arranque · fase B en construcción | PR 4 de la fase B | 05-ene | ${celda} | x |`, { ahoraMs: AHORA })[0];
    assert.ok(performance.now() - t0 < TOPE_TIEMPO_MS);
    assert.deepEqual([despues.estado, despues.fase, despues.siguiente, despues.hito], ['EN_CURSO', 'Arranque · fase B en construcción', 'PR 4 de la fase B', '2027-01-05']);
    // la celda hostil es el propio Estado: su comienzo se lee (fase, estado) y las celdas que le siguen en la fila tambien (no hay tope de linea)
    const t1 = performance.now();
    const dentro = parsearTablero(`${CABECERA}| IDC | [009] Cerebro inventado | Arranque · fase B en construcción ${celda} | PR 4 de la fase B | 05-ene | — | x |`, { ahoraMs: AHORA })[0];
    assert.ok(performance.now() - t1 < TOPE_TIEMPO_MS);
    assert.deepEqual([dentro.estado, dentro.fase, dentro.siguiente, dentro.hito], ['EN_CURSO', 'Arranque · fase B en construcción', 'PR 4 de la fase B', '2027-01-05']);
  }
});

test('leerTablero lee un archivo hostil de ~1 MB (justo bajo el tope del archivo), registra UNA vez el aviso fijo y devuelve las filas de antes del recorte', async () => {
  await conTemporal(async (d) => {
    const archivo = path.join(d, 'TABLERO.md');
    const cabeza = `${CABECERA}| IDC | [009] Cerebro inventado | Arranque · fase A | PR 2 | — | — | x |\n`;
    fs.writeFileSync(archivo, `${cabeza}| IDC | [010] Vigía inventado | ${'['.repeat(UN_MB - cabeza.length - 80)} | — | — | — | x |\n`);
    const lineas = [];
    const t0 = performance.now();
    const r = await leerTablero({ archivo, ahoraMs: AHORA, registrar: (l) => lineas.push(l) });
    assert.ok(performance.now() - t0 < TOPE_TIEMPO_MS);
    assert.equal(r.ok, true);
    assert.deepEqual(r.valor.map((f) => [f.codigo, f.fase, f.siguiente]), [['[009]', 'Arranque · fase A', 'PR 2'], ['[010]', null, null]]);
    assert.deepEqual(lineas, [AVISO_TABLERO_TOPE]);
  });
});
