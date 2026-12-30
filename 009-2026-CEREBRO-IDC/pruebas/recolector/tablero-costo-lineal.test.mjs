// Parser del TABLERO · el costo NO crece mas que lineal con el tamano de una linea o de una celda (orden 30-12-C, frente 3).
// En la base, tres formas costaban CUADRATICO: `[` o `[a](` sin cierre (el enlace de markdown), una cadena de marcas combinantes con clases de orden invertidas (la normalizacion NFD) y la
// puntuacion antes de «en produccion <hex>» en una fila [008] (la hora se ata hacia atras con una expresion anclada al final). La prueba NO mide segundos absolutos: compara el tiempo con
// N y con 2N y exige que no pase de ~2,75 veces (lineal: 2; cuadratico: 4) mas una holgura fija. Datos inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CABECERA, KIB, filaConCelda, filaProduccion008, milisegundos, repetir } from './apoyo/tablero-hostil.mjs';

const FACTOR_MAXIMO = 2.75;
const HOLGURA_MS = 40;
const BASE_CHARS = 32 * KIB + 13;

/** Pasa si el tiempo con 2N no es mas que FACTOR_MAXIMO veces el de N (mas la holgura); informa los dos tiempos para la medicion. */
function crecimientoLineal(nombre, armar, base = BASE_CHARS) {
  test(`costo lineal: ${nombre} (N y 2N)`, () => {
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
