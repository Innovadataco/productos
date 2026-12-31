/** Cuánto del tope del mes se lleva lo propio y cuánto queda para las menciones. Cuenta inventada, sin fallas. */
import { describe, expect, test } from "vitest";
import { unMes } from "./apoyo/mes";

const TOPE = 22_000_000;
const SIN_TOPE = 1_000_000_000;
/** La primera lectura trae hasta aquí; con la tarifa alta la corta antes su propio tope de 5 US$ (1.000). */
const HISTORIA = 3_200;

/**
 * Treinta días, ciclos cada 30 min, ninguna mención. En micro US$. `queda` es lo que sobra de 22 para las
 * menciones; negativo, lo que faltaría. Con los que no llegan a 22, el tope real da lo mismo que sin tope.
 *
 * | al día | dueña | cifras | propias | historia | seguidores | total  | queda de 22 |
 * | 3      | sí    |  0,84  |  0,089  |   3,20   |    0,30    |  4,43  |    17,57    |
 * | 3      | no    |  0,45  |  0,445  |   5,00   |    0,30    |  6,20  |    15,81    |
 * | 24     | sí    |  3,09  |  0,72   |   3,20   |    0,30    |  7,31  |    14,69    |
 * | 24     | no    |  3,60  |  3,60   |   5,00   |    0,30    | 12,49  |     9,51    |
 * | 96     | sí    |  5,21  |  2,88   |   3,20   |    0,30    | 11,59  |    10,41    |
 * | 96     | no    | 14,39  | 14,39   |   5,00   |    0,30    | 34,08  |   -12,08    |
 */
const SIN_LIMITE = [
  { alDia: 3, cadaMin: 480, dueno: true, gasto: [840_000, 89_000, 3_200_000, 300_000] },
  { alDia: 3, cadaMin: 480, dueno: false, gasto: [450_000, 445_000, 5_000_000, 300_000] },
  { alDia: 24, cadaMin: 60, dueno: true, gasto: [3_088_000, 719_000, 3_200_000, 300_000] },
  { alDia: 24, cadaMin: 60, dueno: false, gasto: [3_595_000, 3_595_000, 5_000_000, 300_000] },
  { alDia: 96, cadaMin: 15, dueno: true, gasto: [5_210_000, 2_878_000, 3_200_000, 300_000] },
  { alDia: 96, cadaMin: 15, dueno: false, gasto: [14_390_000, 14_390_000, 5_000_000, 300_000] },
];

describe("el gasto de treinta días por concepto", () => {
  test.each(SIN_LIMITE)("$alDia al día, dueña $dueno, sin tope", async ({ cadaMin, dueno, gasto }) => {
    const { reparto, agotado } = await unMes({ cadaMin, dueno, historia: HISTORIA, topeMicroUsd: SIN_TOPE });
    const { cifras, propias, historia, seguidores, resto, total } = reparto;
    expect([cifras, propias, historia, seguidores]).toEqual(gasto);
    expect([resto, total, agotado]).toEqual([0, gasto.reduce((a, b) => a + b, 0), null]);
  }, 300_000);

  test("96 al día con tarifa alta y el tope de 22: se agota el día 18 y desde ahí no se lee nada", async () => {
    const mes = await unMes({ cadaMin: 15, dueno: false, historia: HISTORIA, topeMicroUsd: TOPE });
    const { cifras, propias, historia, seguidores, total } = mes.reparto;
    expect([cifras, propias, historia, seguidores]).toEqual([8_360_000, 8_370_000, 5_000_000, 180_000]);
    // Lo que sobra no alcanza para reservar una página de menciones, y ellas van primero: no sigue nada más.
    expect([total, TOPE - total]).toEqual([21_910_000, 90_000]);
    expect(mes.agotado).toBe(18);
    expect(mes.ultimoDia).toEqual({ historia: 1, menciones: 18, propias: 18, seguidores: 18, cifras: 18 });
  }, 300_000);
});
