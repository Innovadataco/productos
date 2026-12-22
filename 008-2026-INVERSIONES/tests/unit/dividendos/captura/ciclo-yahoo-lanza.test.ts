// Si el pedido a Yahoo LANZA (algo que `obtenerDividendosYahoo` no hace, pero un cambio futuro o un fallo del entorno sí podría), la cuenta del día se guarda
// igual con las peticiones intentadas (cuentan para el tope de 60) y el error se propaga después. Yahoo falso por módulo.
import type { PrismaClient } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { correrCapturaDividendos } from "@/dividendos/captura/ciclo";
import type { EstadoDia, EstadoDividendos } from "@/dividendos/captura/estado";

const obtener = vi.hoisted(() => vi.fn());
vi.mock("@/dividendos/captura/yahoo-div", () => ({ obtenerDividendosYahoo: obtener }));

describe("correrCapturaDividendos · Yahoo lanza", () => {
  it("la petición que lanzó cuenta: el estado guarda las dos intentadas, sin marcar la corrida como hecha, y el error se propaga", async () => {
    obtener.mockResolvedValueOnce({ ok: true, dividendos: [], descartados: [] }).mockRejectedValueOnce(new Error("boom de Yahoo"));
    const guardados: Array<[string, EstadoDia]> = [];
    const estado: EstadoDividendos = { leer: async () => ({ peticiones: 0, hecho: false }), guardar: async (d, e) => void guardados.push([d, e]) };
    const ahora = new Date("2027-02-12T23:00:00Z");
    const opciones = {
      buscar: async () => new Response("{}"), ahora, urlYahoo: "https://query1.finance.yahoo.com", pausaMs: 0, estado,
      especies: async () => [{ id: "a", nemotecnico: "FICTA" }, { id: "b", nemotecnico: "FICTB" }, { id: "c", nemotecnico: "FICTC" }],
      simbolo: async () => "X.CL", guardar: async () => ({ nuevos: 0, corregidos: 0, yaNoPublicados: 0, fueraDeVentana: 0, rechazados: 0, omitidosPorTope: 0, rechazadosPorTopeFilas: 0, vigentesDistintos: 0, truncada: false }),
    };
    await expect(correrCapturaDividendos({} as PrismaClient, opciones)).rejects.toThrow("boom de Yahoo");
    expect(guardados).toEqual([["2027-02-12", { peticiones: 2, hecho: false }]]);
    expect(obtener).toHaveBeenCalledTimes(2);
  });
});
