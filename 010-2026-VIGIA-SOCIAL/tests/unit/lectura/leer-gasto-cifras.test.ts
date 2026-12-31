/** Lo que se paga por las cifras cuando su escritura está rota un mes entero. Cuenta inventada. */
import { describe, expect, test } from "vitest";
import { DIAS, unMes } from "./apoyo/mes";

/**
 * Publicando cada 15 min y fallando toda escritura. La hora: 4 intentos el día 1, 1 el día 2 antes del aviso y
 * 1 por día después, de 20 publicaciones: (4 + 1 + 28) × 20 = 660. La diaria (solo dueña): 30 × 80 = 2400.
 * Dueña, 0,001 US$: 3060 × 0,001 = 3,06. Alta, 0,005 US$: 660 × 0,005 = 3,30.
 */
const COTA_MICRO_USD = [
  { dueno: true, cota: (33 * 20 + DIAS * 80) * 1_000 },
  { dueno: false, cota: 33 * 20 * 5_000 },
];

describe("treinta días con la escritura de cifras rota", () => {
  test.each(COTA_MICRO_USD)("dueña $dueno: el gasto de cifras queda bajo la cota", async ({ dueno, cota }) => {
    const { mes, ciclo } = await unMes({ cadaMin: 15, falla: 1, dueno });
    expect(mes.microUsd).toBeLessThanOrEqual(cota);
    expect(mes.microUsd).toBeGreaterThan(cota * 0.8);
    // X contestó bien: se cuenta para el tope del ciclo y no para el freno diario.
    expect([ciclo.dudoso(), ciclo.estado().freno, ciclo.estado().pausa.fallas]).toEqual([0, null, 0]);
    expect(ciclo.total()).toBeGreaterThan(mes.microUsd);
  }, 120_000);
});

/**
 * El día más caro desde el tercero y el total de 30 días: [peticiones, publicaciones, micro US$]. «Antes» es sin
 * bajar el ritmo con el aviso, medido con este mismo simulador; no se puede repetir con el código de ahora.
 *
 * | por día, falla desde la página | dueña | antes: día · 30 días          |
 * | 3, la 1                        | sí    | 5/37/0,037 · 150/997/1,00     |
 * | 3, la 1                        | no    | 4/12/0,060 · 120/355/1,78     |
 * | 96, la 1                       | sí    | 5/160/0,160 · 150/4702/4,70   |
 * | 96, la 1                       | no    | 4/80/0,400 · 120/2381/11,91   |
 * | 96, la 2                       | sí    | 9/240/0,240 · 266/7022/7,02   |
 * | 96, la 2                       | no    | 8/160/0,800 · 236/4701/23,51  |
 * | 96, la 5 (la última)           | sí    | 21/448/0,448 · 614/13054/13,05 |
 * | 96, la 5 (la última)           | no    | 20/368/1,840 · 584/10733/53,67 |
 */
const TABLA = [
  { cadaMin: 480, falla: 1, dueno: true, dia: [2, 27, 27_000], mes: [63, 708, 708_000] },
  { cadaMin: 480, falla: 1, dueno: false, dia: [1, 2, 10_000], mes: [33, 66, 330_000] },
  { cadaMin: 15, falla: 1, dueno: true, dia: [2, 100, 100_000], mes: [63, 2_962, 2_962_000] },
  { cadaMin: 15, falla: 1, dueno: false, dia: [1, 20, 100_000], mes: [33, 641, 3_205_000] },
  { cadaMin: 15, falla: 2, dueno: true, dia: [9, 240, 240_000], mes: [196, 5_622, 5_622_000] },
  { cadaMin: 15, falla: 2, dueno: false, dia: [8, 160, 800_000], mes: [166, 3_301, 16_505_000] },
  { cadaMin: 15, falla: 5, dueno: true, dia: [21, 448, 448_000], mes: [424, 9_574, 9_574_000] },
  { cadaMin: 15, falla: 5, dueno: false, dia: [20, 368, 1_840_000], mes: [394, 7_253, 36_265_000] },
] as const;

describe("cuánto se paga por las cifras con la escritura rota", () => {
  test.each(TABLA)("cada $cadaMin min, desde la página $falla, dueña $dueno", async ({ dia, mes, ...caso }) => {
    const d = await unMes(caso);
    const mayor = d.porDia.slice(2).reduce((a, b) => (b.microUsd > a.microUsd ? b : a));
    const fila = (g: typeof mayor) => [g.peticiones, g.publicaciones, g.microUsd];
    expect([fila(mayor), fila(d.mes)]).toEqual([dia, mes]);
  }, 120_000);
});
