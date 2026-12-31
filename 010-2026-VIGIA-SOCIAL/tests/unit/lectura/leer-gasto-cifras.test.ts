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
 * El día más caro desde el tercero y el total de 30 días: [peticiones, publicaciones, micro US$], y cuántas se
 * quedaron sin su cifra de la hora. Publicando 96 al día salvo la primera pareja (3). Mediciones anteriores de
 * 30 días, con este simulador, que el código de ahora ya no repite (dueña / alta, en US$):
 *
 * | falla desde la página | sin bajar el ritmo | bajándolo, sin retomar |
 * | 1                     | 4,70 / 11,91       | 2,96 / 3,21            |
 * | 2                     | 7,02 / 23,51       | 5,62 / 16,51           |
 * | 5 (la última)         | 13,05 / 53,67      | 9,57 / 36,27           |
 */
const CASOS = [
  { nombre: "3 al día, falla la 1", cadaMin: 480, falla: 1 },
  { nombre: "falla la 1", cadaMin: 15, falla: 1 },
  { nombre: "falla la 2", cadaMin: 15, falla: 2 },
  { nombre: "falla la 5", cadaMin: 15, falla: 5 },
  { nombre: "sin fallas", cadaMin: 15 },
  { nombre: "una cifra que la base rechaza siempre", cadaMin: 15, mala: 2_040 },
] as const;

type Cifras = readonly [dia: readonly number[], mes: readonly number[], sinCifra: number];
/** Por caso: [dueña, tarifa alta]. */
const TABLA: readonly (readonly [Cifras, Cifras])[] = [
  [[[2, 27, 27_000], [63, 708, 708_000], 87], [[1, 2, 10_000], [33, 66, 330_000], 87]],
  [[[2, 100, 100_000], [63, 2_962, 2_962_000], 2_780], [[1, 20, 100_000], [33, 641, 3_205_000], 2_780]],
  [[[9, 240, 240_000], [196, 5_622, 5_622_000], 1_121], [[8, 160, 800_000], [166, 3_301, 16_505_000], 1_121]],
  [[[32, 262, 262_000], [1_366, 5_248, 5_248_000], 53], [[31, 182, 910_000], [1_336, 2_927, 14_635_000], 53]],
  [[[48, 174, 174_000], [1_439, 5_138, 5_138_000], 0], [[48, 96, 480_000], [1_438, 2_875, 14_375_000], 0]],
  [[[32, 228, 228_000], [1_403, 5_218, 5_218_000], 6], [[31, 148, 740_000], [1_401, 2_953, 14_765_000], 6]],
];
const FILAS = CASOS.flatMap((caso, i) => [
  { ...caso, dueno: true, espera: TABLA[i]![0] },
  { ...caso, dueno: false, espera: TABLA[i]![1] },
]);

describe("cuánto se paga por las cifras en un mes", () => {
  test.each(FILAS)("$nombre, dueña $dueno", async ({ espera, nombre: _nombre, ...caso }) => {
    const d = await unMes(caso);
    const mayor = d.porDia.slice(2).reduce((a, b) => (b.microUsd > a.microUsd ? b : a));
    const fila = (g: typeof mayor) => [g.peticiones, g.publicaciones, g.microUsd];
    expect([fila(mayor), fila(d.mes), d.sinCifraDeHora]).toEqual(espera);
    // Pasado un día, cada una tiene su cifra de la hora o consta que no la tendrá; nunca ceros de relleno.
    const tomadas = d.mostradas.flatMap((c) => (c.estado === "tomada" ? [c.cifras] : []));
    expect(tomadas.length + d.sinCifraDeHora).toBe(d.mostradas.length);
    expect(tomadas.every((c) => Object.values(c).every((n) => n !== null && n > 0))).toBe(true);
  }, 120_000);
});
