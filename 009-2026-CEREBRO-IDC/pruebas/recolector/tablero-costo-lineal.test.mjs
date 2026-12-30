// Parser del TABLERO · el costo del parser ENTERO no crece mas que lineal con el tamano de una linea o de una celda (orden 30-12-C, frente 3).
// En la base, tres formas costaban CUADRATICO: `[` o `[a](` sin cierre (el enlace de markdown), una cadena de marcas combinantes con clases de orden invertidas (la normalizacion NFD) y la
// puntuacion antes de «en produccion <hex>» en una fila [008] (la hora se ata hacia atras con una expresion anclada al final). La prueba NO mide segundos absolutos: compara el tiempo con
// N y con 2N y exige que no pase de ~2,75 veces (lineal: 2; cuadratico: 4) mas una holgura fija. Datos inventados.
//
// QUE PRUEBA ESTO Y QUE NO (revision de codigo, MEDIO-1): con N = 32 KiB y 2N = 64 KiB en UNA celda, el TOPE DE CELDA (`TOPE_CELDA_CHARS`, 4096 unidades UTF-16 crudas) corta las dos
// celdas a 4 KiB antes de `limpiar`: lo que se compara son dos celdas acotadas. Por eso estas pruebas SOLO detectan que se quite o se suba el tope de celda; NO detectan que el parser deje
// de usar las ayudas lineales (`quitarEnlaces`, `quitarPuntuacionFinal`, `limitarMarcas`). Eso lo atan otras dos pruebas: `tablero-ayudas-lineales.test.mjs` (cada ayuda SUELTA, sin tope) y
// `tablero-costo-muchas-celdas.test.mjs` (el parser con MUCHAS celdas del tamano del tope, donde el costo por celda de la base se acumula).
import test from 'node:test';
import assert from 'node:assert/strict';
import { CABECERA, KIB, filaConCelda, filaProduccion008, milisegundos, repetir } from './apoyo/tablero-hostil.mjs';

const FACTOR_MAXIMO = 2.75;
const HOLGURA_MS = 40;
const BASE_CHARS = 32 * KIB + 13;

/** Pasa si el tiempo con 2N no es mas que FACTOR_MAXIMO veces el de N (mas la holgura); informa los dos tiempos para la medicion. */
function crecimientoLineal(nombre, armar, base = BASE_CHARS) {
  test(`costo lineal con el tope de celda: ${nombre} (N y 2N)`, () => {
    const t1 = milisegundos(armar(base));
    const t2 = milisegundos(armar(base * 2));
    console.log(`# medicion ${nombre}: N=${base} ${t1.toFixed(1)} ms · 2N=${base * 2} ${t2.toFixed(1)} ms · razon ${(t2 / Math.max(t1, 0.01)).toFixed(2)}`);
    assert.ok(t2 <= FACTOR_MAXIMO * t1 + HOLGURA_MS, `${nombre}: ${t1.toFixed(1)} ms con N y ${t2.toFixed(1)} ms con 2N`);
  });
}

const combinantesInvertidos = (n) => `e${'\u0301'.repeat(n / 2)}${'\u0316'.repeat(n / 2)}`;

// control: una forma que ya era lineal, para que el metodo no dependa de la suerte
crecimientoLineal('control, celda Estado de una sola letra', (n) => CABECERA + filaConCelda('estado', 'x'.repeat(n)));

// el enlace de markdown
for (const columna of ['iniciativa', 'estado', 'hito', 'bloqueo']) {
  crecimientoLineal(`corchetes de apertura sin cierre en ${columna}`, (n) => CABECERA + filaConCelda(columna, '['.repeat(n)));
  crecimientoLineal(`«[a](» repetido sin «)» en ${columna}`, (n) => CABECERA + filaConCelda(columna, repetir('[a](', n)), BASE_CHARS * 2);
}
// la normalizacion NFD de la celda Estado y de la columna Fecha
crecimientoLineal('marcas combinantes con orden invertido en Estado', (n) => CABECERA + filaConCelda('estado', combinantesInvertidos(n)));
crecimientoLineal('marcas combinantes con orden invertido en Fecha', (n) => CABECERA + filaConCelda('fecha', combinantesInvertidos(n)));
// la hora del despliegue de [008]
for (const [forma, trozo] of [['comas', ','], ['guion y espacio', '- '], ['punto y espacio', '. '], ['dos puntos', ':'], ['punto medio', ' · '], ['parentesis', '(']]) {
  crecimientoLineal(`puntuacion repetida (${forma}) antes de «en produccion» en [008]`, (n) => CABECERA + filaProduccion008(`${repetir(trozo, n)}x`));
}
