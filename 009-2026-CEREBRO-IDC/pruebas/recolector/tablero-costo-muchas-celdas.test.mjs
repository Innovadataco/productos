// Parser del TABLERO · MUCHAS celdas del tamano del tope (revision de codigo, MEDIO-1): ata que el parser USE las ayudas lineales (`quitarEnlaces`, `quitarPuntuacionFinal`, `limitarMarcas`).
// El tope de celda corta ANTES de `limpiar`, asi que una sola celda de 4 KiB cuesta milisegundos aunque `limpiar` volviera a la expresion cuadratica de la base; lo que la delata es el costo
// ACUMULADO de muchas celdas de ese tamano (un TABLERO de ~1 MB cabe en unas 40 filas de 7 celdas). Cada prueba compara el TABLERO hostil con uno NEUTRO del mismo tamano (misma forma, relleno
// «x»): con las ayudas el costo es el mismo; con la base es de varias veces mas. Ademas hay un tope absoluto holgado y la razon al duplicar el NUMERO de celdas. Datos inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SEGUNDO_MS } from '../../recolector/constantes.mjs';
import { TOPE_CELDA_CHARS } from '../../recolector/tablero-topes.mjs';
import { CABECERA, milisegundos } from './apoyo/tablero-hostil.mjs';

const FACTOR_VS_NEUTRO = 5;
const HOLGURA_MS = 60;
const FACTOR_AL_DUPLICAR = 2.75;
const TOPE_ABSOLUTO_MS = 2 * SEGUNDO_MS;
/** Un poco menos que el tope de celda (la celda cruda lleva un espacio antes y otro despues). */
const LARGO_CELDA = TOPE_CELDA_CHARS - 6;
const FILAS_DE_SIETE_CELDAS = 36;
const FILAS_008 = 80;

/** Una celda de `LARGO_CELDA` caracteres hecha repitiendo `trozo`. */
const celda = (trozo) => trozo.repeat(Math.ceil(LARGO_CELDA / trozo.length)).slice(0, LARGO_CELDA);
const COLA_UN_CIERRE = 'a]x';
/** Una celda de muchos «[» y UN solo «]» (sin «(» detras) al final: cada «[» ve el mismo «]» lejano. */
const celdaUnCierre = () => `${'['.repeat(LARGO_CELDA - COLA_UN_CIERRE.length)}${COLA_UN_CIERRE}`;

/** `filas` filas de 7 celdas: el area y 6 celdas de `trozo` (iniciativa, estado, hito, fecha, bloqueo, ficha). Un TABLERO de ~1 MB con 36 filas. */
const tableroDeSieteCeldas = (trozo, filas) => `${CABECERA}${`| IDC | ${[1, 2, 3, 4, 5, 6].map(() => (trozo === null ? celdaUnCierre() : celda(trozo))).join(' | ')} |\n`.repeat(filas)}`;
/** `filas` filas [008] cuya celda Estado es `trozo` repetido, una letra (que impide que la tirada llegue al final: la forma cuadratica de la base) y luego «en produccion <hex>» (la hora de despliegue se ata hacia atras). */
const tableroDe008 = (trozo, filas) => `${CABECERA}${`| IDC | [008] Inversiones inventado | ${celda(trozo).slice(0, LARGO_CELDA - 32)}x en producción abcdef0 | — | — | — | x |\n`.repeat(filas)}`;
/** `filas` filas con las celdas Estado y Fecha de marcas combinantes con orden invertido (las dos que se normalizan enteras). */
const marcas = (neutro) => (neutro ? 'x'.repeat(LARGO_CELDA) : `e${'\u0301'.repeat((LARGO_CELDA - 1) / 2)}${'\u0316'.repeat((LARGO_CELDA - 1) / 2)}`);
const tableroDeMarcas = (neutro, filas) => `${CABECERA}${`| IDC | [009] Cerebro inventado | ${marcas(neutro)} | PR 3 | ${marcas(neutro)} | — | x |\n`.repeat(filas)}`;

function comparar(nombre, hostil, neutro, filas) {
  test(`muchas celdas del tope: ${nombre}`, () => {
    const textoHostil = hostil(filas);
    const th = milisegundos(textoHostil);
    const tn = milisegundos(neutro(filas));
    const t1 = milisegundos(hostil(filas / 2));
    console.log(`# medicion ${nombre}: ${filas} filas ${th.toFixed(1)} ms · neutro ${tn.toFixed(1)} ms · ${filas / 2} filas ${t1.toFixed(1)} ms · ${(textoHostil.length / 1024).toFixed(0)} KiB`);
    assert.ok(th < TOPE_ABSOLUTO_MS, `${nombre}: ${th.toFixed(0)} ms (tope absoluto ${TOPE_ABSOLUTO_MS} ms)`);
    assert.ok(th <= FACTOR_VS_NEUTRO * tn + HOLGURA_MS, `${nombre}: hostil ${th.toFixed(1)} ms contra neutro ${tn.toFixed(1)} ms`);
    assert.ok(th <= FACTOR_AL_DUPLICAR * t1 + HOLGURA_MS, `${nombre}: ${filas / 2} filas ${t1.toFixed(1)} ms, ${filas} filas ${th.toFixed(1)} ms`);
  });
}

// el enlace de markdown, en las 6 celdas de cada fila
comparar('«[» sin cierre en 6 celdas por fila', (n) => tableroDeSieteCeldas('[', n), (n) => tableroDeSieteCeldas('x', n), FILAS_DE_SIETE_CELDAS);
comparar('«[a](» sin «)» en 6 celdas por fila', (n) => tableroDeSieteCeldas('[a](', n), (n) => tableroDeSieteCeldas('x', n), FILAS_DE_SIETE_CELDAS);
comparar('muchos «[» y un solo «]» sin «(» en 6 celdas por fila', (n) => tableroDeSieteCeldas(null, n), (n) => tableroDeSieteCeldas('x', n), FILAS_DE_SIETE_CELDAS);
// la puntuacion antes de «en produccion <hex>» en [008]
for (const [forma, trozo] of [['comas', ','], ['guion y espacio', '- '], ['punto medio', '·'], ['parentesis', '('], ['dos puntos', ':']]) {
  comparar(`${forma} antes de «en produccion» en filas [008]`, (n) => tableroDe008(trozo, n), (n) => tableroDe008('x', n), FILAS_008);
}
// la normalizacion de Estado y Fecha
comparar('marcas combinantes invertidas en Estado y Fecha', (n) => tableroDeMarcas(false, n), (n) => tableroDeMarcas(true, n), FILAS_008);

test('la forma de estas pruebas es la que dice: ~1 MB en 36 filas de 7 celdas, y cada celda hostil mide casi el tope de celda', () => {
  const t = tableroDeSieteCeldas('[', FILAS_DE_SIETE_CELDAS);
  assert.ok(t.length > 800 * 1024 && t.length <= 1024 * 1024, `bytes: ${t.length}`);
  assert.equal(celda('[a](').length, LARGO_CELDA);
  assert.equal(celdaUnCierre().length, LARGO_CELDA);
  assert.ok(LARGO_CELDA < TOPE_CELDA_CHARS && LARGO_CELDA > TOPE_CELDA_CHARS - 16);
  assert.ok(tableroDe008(',', FILAS_008).includes(' en producción abcdef0 |'));
});
