// Defecto d): la línea del ciclo dice cuántas especies no trajeron ninguna barra. Solo el número, sin nemotécnicos.
import { describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { correrCicloIntradia } from "@/precios/intradia/ciclo";
import { reporteCiclo } from "@/precios/intradia/reporte";

const cot = (texto: string): number => new Date(`${texto.replace(" ", "T")}:00-05:00`).getTime();

describe("reporteCiclo · especies sin barras", () => {
  it("la primera línea lleva el conteo de especies sin barras", () => {
    const r = { codigo: 0 as const, especies: 12, peticiones: 12, barrasNuevas: 9, negociosNuevos: 4, sinBarras: 3, fallidas: [], sinCalendario: false, avisos: [] };
    expect(reporteCiclo(r).lineas[0]).toBe("Intradía: 12 especies, 12 peticiones, 9 barras nuevas, 4 negocios nuevos, 3 especies sin barras.");
  });
});

describe("correrCicloIntradia · sinBarras", () => {
  const db = { calendarioBvc: { findMany: async () => [] }, simboloPrecio: { findFirst: async () => null } } as unknown as PrismaClient;
  const AHORA = new Date(cot("2027-02-09 11:50"));
  const respuesta = (ts: number[]) => new Response(JSON.stringify({ chart: { result: [{ meta: { currency: "COP" }, timestamp: ts, indicators: { quote: [{ close: ts.map(() => 10), volume: ts.map(() => 5) }] } }] } }), { status: 200 });

  it("cuenta las especies cuya respuesta no trajo ninguna barra de hoy (no las fallidas)", async () => {
    const especies = [1, 2, 3, 4].map((k) => ({ id: `id-ficticio-${k}`, nemotecnico: `FICTICIAZZ${k}` }));
    let n = 0;
    const buscar = async (): Promise<Response> => {
      n += 1;
      if (n === 1) return respuesta([cot("2027-02-09 09:30") / 1000]); // trae barra
      if (n === 2) return respuesta([]); // sin barras
      if (n === 3) return new Response("{}", { status: 404 }); // fallida
      return respuesta([cot("2027-02-08 09:30") / 1000]); // solo de otro día: sin barras de hoy
    };
    const r = await correrCicloIntradia(db, { buscar, ahora: AHORA, urlYahoo: "https://query2.finance.yahoo.com", pausaMs: 0, especies: async () => especies, guardar: async (_id, barras) => barras.length });
    expect(r.sinBarras).toBe(2);
    expect(r.fallidas).toHaveLength(1);
  });
});
