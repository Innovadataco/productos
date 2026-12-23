// INV-SPEC-18 · F4 · volumen de leerTodosLosEsperadosUnidos (src/esperados/unidos.ts): lee TODOS los esperados vigentes, SIN tope (un tope silencioso truncaría datos).
// Con 80 especies × 3 cuotas (240 esperados y sus 240 decretos) en una base falsa: no lanza, devuelve los 240 unidos, el número de consultas NO crece con las especies
// (es constante: una por tabla leída, nunca una por especie), la lista de especies que se pasa a la lectura no trae repetidas (la base falsa no aplica `distinct`; la real sí,
// y aun así la lista no debe depender de ello) y corre en menos de 2 s. Solo datos ficticios.
import { describe, expect, it } from "vitest";
import { leerTodosLosEsperadosUnidos } from "@/esperados/unidos";
import { baseFalsa, filaDeBase, guardado, HOY, unido, type EsperadoGuardadoF4 } from "../dividendos/apoyo/esperados.ficticio";

const CUOTAS = [1, 2, 3] as const;
/** Tope de consultas a la base, sin importar cuántas especies haya: especies, esperados y las tres de decretos. */
const MAX_CONSULTAS = 5;

/** `n` especies × 3 cuotas: cada esperado coherente con su decreto (la fila de la base y el decreto, como los leería la base real). */
function escenario(n: number) {
  const pares = Array.from({ length: n }, (_v, i) =>
    CUOTAS.map((cuota) => unido({ instrumentoId: `fict-especie-${i}`, cuota, decretoId: `fict-decreto-${i}-${cuota}` } satisfies Partial<EsperadoGuardadoF4>)));
  const unidos = pares.flat();
  return {
    esperados: unidos.map((u) => filaDeBase(u.esperado)),
    decretos: unidos.map((u) => ({ ...u.decreto })),
    total: unidos.length,
  };
}

describe("leerTodosLosEsperadosUnidos con 80 especies × 3 cuotas", () => {
  it("el escenario tiene 240 esperados coherentes (control de la prueba)", () => {
    const e = escenario(80);
    expect(e.total).toBe(240);
    expect(new Set(e.esperados.map((f) => f["clave"])).size).toBe(240);
    expect(guardado({ instrumentoId: "fict-especie-0", cuota: 1 }).clave).toBe(e.esperados[0]!["clave"]);
  });

  it("no lanza y devuelve los 240 unidos, sin descartes ni por revisar (sin tope)", async () => {
    const e = escenario(80);
    const { db } = baseFalsa({ esperados: e.esperados, decretos: e.decretos });
    const r = await leerTodosLosEsperadosUnidos(db, HOY);
    expect(r.unidos).toHaveLength(240);
    expect(r.descartados).toEqual([]);
    expect(r.porRevisar).toBe(0);
  });

  it("el número de consultas es constante: igual con 2 que con 80 especies, y no más de cinco", async () => {
    const consultas = async (n: number): Promise<number> => {
      const e = escenario(n);
      const { db, llamadas } = baseFalsa({ esperados: e.esperados, decretos: e.decretos });
      await leerTodosLosEsperadosUnidos(db, HOY);
      return llamadas();
    };
    const pocas = await consultas(2);
    const muchas = await consultas(80);
    expect(muchas).toBe(pocas);
    expect(muchas).toBeLessThanOrEqual(MAX_CONSULTAS);
  });

  it("a la lectura de decretos y de esperados se le pasa cada especie una sola vez (80, no 240)", async () => {
    const e = escenario(80);
    const { db, modelos } = baseFalsa({ esperados: e.esperados, decretos: e.decretos });
    await leerTodosLosEsperadosUnidos(db, HOY);
    const [args] = modelos.dividendoDecretado.findMany.mock.calls[0]!;
    const especies = (args as { where: { instrumentoId: { in: string[] } } }).where.instrumentoId.in;
    expect(especies).toHaveLength(80);
    expect(new Set(especies).size).toBe(80);
  });

  it("corre en menos de 2 s", async () => {
    const e = escenario(80);
    const { db } = baseFalsa({ esperados: e.esperados, decretos: e.decretos });
    const t0 = performance.now();
    await leerTodosLosEsperadosUnidos(db, HOY);
    expect(performance.now() - t0).toBeLessThan(2000);
  });

  it("sin esperados no hay nada que unir y no se lee ningún decreto", async () => {
    const { db, modelos } = baseFalsa({ decretos: escenario(3).decretos });
    expect(await leerTodosLosEsperadosUnidos(db, HOY)).toEqual({ unidos: [], descartados: [], porRevisar: 0 });
    expect(modelos.dividendoDecretado.findMany).not.toHaveBeenCalled();
  });
});
