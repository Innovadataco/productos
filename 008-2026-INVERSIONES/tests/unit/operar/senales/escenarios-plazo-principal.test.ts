// E3b (b) · B6a · T5 · UNA sola fuente del «plazo principal = 3 meses» (`PLAZO_PRINCIPAL_ESCENARIOS`, minimo-cierres.ts): el dominio (escenarios.ts) y la pantalla (vista-senales.ts, vista.ts) la importan; ya no hay dos constantes.
// Con los mínimos de hoy (250 en 1, 3 y 6 meses) cambiar el plazo principal de 3 a 6 NO cambia ningún resultado, y eso escondía la constante: aquí se distingue con una tabla de mínimos HIPOTÉTICA (6 meses pide 400; `vi.mock`), donde el plazo
// principal decide si la señal entera tiene dato. Datos FICTICIOS.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/operar/senales/minimo-cierres", async (importar) => {
  const origen = await importar<typeof import("@/operar/senales/minimo-cierres")>();
  return { ...origen, MINIMO_CIERRES_ESCENARIOS: Object.freeze({ 1: 250, 3: 250, 6: 400, 12: 500 }) };
});

import { senalEscenarios, type CorridaEscenarios, type OrdenEscenarios, type SenalEscenariosV3 } from "@/operar/senales/escenarios";
import { PLAZO_PRINCIPAL_ESCENARIOS } from "@/operar/senales/minimo-cierres";
import { dosLados } from "./apoyo/tarifas.ficticio";
import { D, escenariosFabricados, preciosDe, type PreciosPorPlazo } from "./apoyo/escenarios.ficticio";

const PRECIOS: PreciosPorPlazo = {
  1: preciosDe(21, 900, 1100, 6),
  3: preciosDe(21, 900, 1000, 11, [1300, ...Array.from({ length: 10 }, () => 1400)]),
  6: preciosDe(21, 900, 1200, 16),
  12: preciosDe(21, 900, 1250, 1),
};
const corrida = (cierres: number): CorridaEscenarios => ({ estado: "CORRIDA", escenarios: escenariosFabricados(PRECIOS), cierres });
const venta: OrdenEscenarios = { lado: "VENTA", cantidad: 100n, precio: D(1000), tarifas: dosLados() };
const estados = (s: SenalEscenariosV3): string[] => (s.estado === "INFORMATIVA" ? s.valor.plazos.map((p) => p.estado) : [`${s.estado}:${s.motivoSinDato}`]);

describe("T5 · el plazo principal decide si la señal entera tiene dato (con mínimos distintos en 3 y 6 meses)", () => {
  it("el plazo principal es 3 meses", () => {
    expect(PLAZO_PRINCIPAL_ESCENARIOS).toBe(3);
  });
  it("300 cierres alcanzan el mínimo de 3 meses (250) y no el de 6 (400): la señal TIENE dato, con 6 y 12 meses INSUFICIENTE (con 6 como principal saldría SIN_DATO)", () => {
    expect(estados(senalEscenarios({ corrida: corrida(300), orden: venta }))).toEqual(["OK", "OK", "INSUFICIENTE", "INSUFICIENTE"]);
  });
  it("249 cierres no alcanzan el mínimo de 3 meses: SIN_DATO HISTORIA_INSUFICIENTE", () => {
    expect(estados(senalEscenarios({ corrida: corrida(249), orden: venta }))).toEqual(["SIN_DATO:HISTORIA_INSUFICIENTE"]);
  });
  it("400 cierres: 1, 3 y 6 meses con dato y 12 meses INSUFICIENTE", () => {
    expect(estados(senalEscenarios({ corrida: corrida(400), orden: venta }))).toEqual(["OK", "OK", "OK", "INSUFICIENTE"]);
  });
});

describe("T5 · una sola constante: ni el dominio ni la pantalla declaran la suya", () => {
  const sinComentarios = (ruta: string): string => readFileSync(new URL(`../../../../${ruta}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  it.each(["src/operar/senales/escenarios.ts", "src/app/operar/decision/vista-senales.ts", "src/app/operar/decision/vista.ts"])("%s importa `PLAZO_PRINCIPAL_ESCENARIOS` de minimo-cierres o no usa plazo principal propio", (ruta) => {
    const fuente = sinComentarios(ruta);
    expect(fuente).not.toMatch(/\b(const|let|var)\s+(PLAZO_PRINCIPAL|MESES_PRINCIPAL)\b/);
    expect(fuente).not.toMatch(/\bMESES_PRINCIPAL\b/);
    expect(fuente, ruta).toMatch(/\bPLAZO_PRINCIPAL_ESCENARIOS\b/);
  });
});
