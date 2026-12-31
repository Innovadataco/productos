/** Cuánto del tope del mes se lleva lo propio y cuánto queda para las menciones. Cuenta inventada, sin fallas. */
import { describe, expect, test } from "vitest";
import { unMes } from "./apoyo/mes";

const TOPE = 22_000_000;
const TOPE_PROPIO = 12_000_000;
/** La primera lectura trae hasta aquí; con la tarifa alta la corta antes su propio tope de 5 US$ (1.000). */
const HISTORIA = 3_200;

/**
 * Treinta días, ciclos cada 30 min, ninguna mención, con los topes reales: 22 en total y 12 para lo propio. En
 * micro US$. `queda` es lo que sobra de 22 para las menciones; `se detiene`, el día en que lo propio llega a 12.
 *
 * | al día | dueña | cifras | propias | historia | seguidores | total  | queda de 22 | se detiene |
 * | 3      | sí    |  0,84  |  0,089  |   3,20   |    0,30    |  4,43  |    17,57    |     no     |
 * | 3      | no    |  0,45  |  0,445  |   5,00   |    0,30    |  6,20  |    15,81    |     no     |
 * | 24     | sí    |  3,09  |  0,72   |   3,20   |    0,30    |  7,30  |    14,70    |     no     |
 * | 24     | no    |  3,31  |  3,32   |   5,00   |    0,28    | 11,91  |    10,09    |   día 28   |
 * | 96     | sí    |  5,20  |  2,88   |   3,20   |    0,30    | 11,58  |    10,42    |     no     |
 * | 96     | no    |  3,40  |  3,43   |   5,00   |    0,08    | 11,91  |    10,09    |   día 8    |
 */
const FILAS = [
  { alDia: 3, cadaMin: 480, dueno: true, gasto: [840_000, 89_000, 3_200_000, 300_000], detenido: null },
  { alDia: 3, cadaMin: 480, dueno: false, gasto: [450_000, 445_000, 5_000_000, 300_000], detenido: null },
  { alDia: 24, cadaMin: 60, dueno: true, gasto: [3_085_000, 719_000, 3_200_000, 300_000], detenido: null },
  { alDia: 24, cadaMin: 60, dueno: false, gasto: [3_310_000, 3_315_000, 5_000_000, 280_000], detenido: 28 },
  { alDia: 96, cadaMin: 15, dueno: true, gasto: [5_198_000, 2_878_000, 3_200_000, 300_000], detenido: null },
  { alDia: 96, cadaMin: 15, dueno: false, gasto: [3_400_000, 3_430_000, 5_000_000, 80_000], detenido: 8 },
];

const mesDe = (cadaMin: number, dueno: boolean) =>
  unMes({ cadaMin, dueno, historia: HISTORIA, topeMicroUsd: TOPE, topePropioMicroUsd: TOPE_PROPIO });

describe("el gasto de treinta días por concepto", () => {
  test.each(FILAS)("$alDia al día, dueña $dueno", async ({ cadaMin, dueno, gasto, detenido }) => {
    const { reparto, agotado, propioDetenido } = await mesDe(cadaMin, dueno);
    const { cifras, propias, historia, seguidores, resto, total } = reparto;
    expect([cifras, propias, historia, seguidores]).toEqual(gasto);
    expect([resto, total, agotado]).toEqual([0, gasto.reduce((a, b) => a + b, 0), null]);
    expect(propioDetenido).toBe(detenido);
  }, 300_000);

  test("96 al día con tarifa alta: quedan al menos 10 US$ para menciones, que siguen tras detenerse lo propio", async () => {
    const mes = await mesDe(15, false);
    expect(mes.reparto.total).toBeLessThanOrEqual(TOPE_PROPIO);
    expect(TOPE - mes.reparto.total).toBeGreaterThanOrEqual(10_000_000);
    expect(mes.ultimoDia).toEqual({ historia: 1, menciones: 30, propias: 8, seguidores: 8, cifras: 8 });
    // Una reserva de menciones por ciclo, los 48 de cada día, también después del día 8.
    expect(mes.ciclo.apuntes.filter((a) => a.clase === "menciones")).toHaveLength(30 * 48);
  }, 300_000);
});

describe("un mes con menciones", () => {
  test.each([true, false])("dueña %s: mientras el tope alcanza se guardan todas y no hay huecos", async (dueno) => {
    const mes = await unMes({ cadaMin: 60, mencionCadaMin: 20, dueno, topeMicroUsd: TOPE, topePropioMicroUsd: TOPE_PROPIO });
    const menciones = await mes.memoria.almacen.leerEstado("menciones");
    expect([mes.agotado, mes.reparto.total < TOPE]).toEqual([null, true]);
    expect([menciones.posibleHueco, menciones.apartadas, menciones.recorrido]).toEqual([false, 0, null]);
    expect(mes.menciones.filter((m) => !mes.guardadas.has(m.id))).toEqual([]);
    expect(mes.guardadas.size).toBeGreaterThan(2_000);
  }, 300_000);
});
