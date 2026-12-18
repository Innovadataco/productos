// E3b (b) · B6a · T3 · el plazo de la 8 se decide por la HISTORIA (`conHistoria.includes(meses)`), no por si hay cifras: si hay historia para el plazo y la cuenta de cifras no lo trae, es un defecto de quien llama o del motor
// y LANZA (RangeError claro); un plazo sin historia sale INSUFICIENTE como siempre. Antes `cifras === undefined` se leía como «sin historia» y fabricaba un INSUFICIENTE con `cierres` por encima del mínimo (una fila inválida).
// Hoy no ocurre (`mantenerContraNetoDeHoy` da un horizonte por cada plazo que se le pasa): se fuerza con el motor de la venta envuelto, que puede soltar un horizonte. Datos FICTICIOS.
import { describe, expect, it, vi } from "vitest";

const forzar = vi.hoisted(() => ({ quitarMes: null as number | null }));
vi.mock("@/operar/decision/neto-hoy", async (importar) => {
  const real = await importar<typeof import("@/operar/decision/neto-hoy")>();
  return {
    ...real,
    mantenerContraNetoDeHoy: (e: Parameters<typeof real.mantenerContraNetoDeHoy>[0]) => {
      const r = real.mantenerContraNetoDeHoy(e);
      return forzar.quitarMes === null ? r : { ...r, horizontes: r.horizontes.filter((h) => h.mes !== forzar.quitarMes) };
    },
  };
});

import { senalEscenarios, type CorridaEscenarios, type OrdenEscenarios, type SenalEscenariosV3 } from "@/operar/senales/escenarios";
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
const estados = (s: SenalEscenariosV3): string[] => (s.estado === "INFORMATIVA" ? s.valor.plazos.map((p) => p.estado) : [s.estado]);

describe("T3 · venta: un plazo CON historia al que el motor no le dio cifras lanza (no se disfraza de INSUFICIENTE)", () => {
  it("CONTROL: sin forzar nada, 500 cierres dan los cuatro plazos con dato y 250 dan el de 12 meses INSUFICIENTE", () => {
    forzar.quitarMes = null;
    expect(estados(senalEscenarios({ corrida: corrida(500), orden: venta }))).toEqual(["OK", "OK", "OK", "OK"]);
    expect(estados(senalEscenarios({ corrida: corrida(250), orden: venta }))).toEqual(["OK", "OK", "OK", "INSUFICIENTE"]);
  });
  it.each([1, 3, 6, 12])("500 cierres (historia en los cuatro) y sin cifras del plazo de %i meses: RangeError que dice cuál plazo", (mes) => {
    forzar.quitarMes = mes;
    try {
      expect(() => senalEscenarios({ corrida: corrida(500), orden: venta })).toThrow(RangeError);
      expect(() => senalEscenarios({ corrida: corrida(500), orden: venta })).toThrow(new RegExp(`${mes} meses`));
    } finally {
      forzar.quitarMes = null;
    }
  });
  it("250 cierres (sin historia para 12 meses): sin cifras del plazo de 12 meses NO lanza y sale INSUFICIENTE con sus cierres y su mínimo, como siempre", () => {
    forzar.quitarMes = 12;
    try {
      const s = senalEscenarios({ corrida: corrida(250), orden: venta });
      if (s.estado !== "INFORMATIVA") throw new Error("esperaba INFORMATIVA");
      expect(s.valor.plazos[3]).toEqual({ meses: 12, estado: "INSUFICIENTE", motivo: "HISTORIA_INSUFICIENTE", cierres: 250, minimo: 500 });
      expect(s.valor.plazos.map((p) => p.estado)).toEqual(["OK", "OK", "OK", "INSUFICIENTE"]);
    } finally {
      forzar.quitarMes = null;
    }
  });
  it("250 cierres y sin cifras del plazo de 6 meses (que SÍ tiene historia): lanza", () => {
    forzar.quitarMes = 6;
    try {
      expect(() => senalEscenarios({ corrida: corrida(250), orden: venta })).toThrow(RangeError);
    } finally {
      forzar.quitarMes = null;
    }
  });
});
