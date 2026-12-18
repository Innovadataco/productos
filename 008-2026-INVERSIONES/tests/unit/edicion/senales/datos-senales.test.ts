// Lo que lee /edicion/senales: la versión vigente por el lector de siempre (leerUmbralesSenales), las últimas 20 versiones como historia y la
// «guardada» de ?guardada=N solo si es una de la historia. Sin ninguna fila, sin vigente (el formulario no se pinta: no hay versión de partida).
// Solo lectura: la base es un doble con findFirst y findMany. Datos inventados.
import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { datosEdicionSenales } from "@/app/edicion/senales/datos";
import { resumenDe, valoresDe } from "@/app/edicion/senales/datos";

const d = (v: string) => new Prisma.Decimal(v);
const fila = (version: number, extra: Partial<Record<string, unknown>> = {}) => ({
  id: `id-${version}`, version, dividendoDiasAviso: 20, comisionPctAviso: d("1.50"), historiaDistanciaPctAviso: d("12.00"), puntasDiferenciaPctAviso: d("2.25"),
  puntasBandaPct: d("10.00"), puntasBandaToleranciaPct: d("0.50"), motivo: `motivo ficticio ${version}`, creadaEn: new Date("2027-01-11T23:41:00.000Z"), ...extra,
});

function baseCon(filas: ReturnType<typeof fila>[]) {
  const findFirst = vi.fn(async () => filas[0] ?? null);
  const findMany = vi.fn(async (_args: unknown) => filas);
  return { db: { umbralSenalVersion: { findFirst, findMany } } as never, findFirst, findMany };
}

describe("datosEdicionSenales", () => {
  it("sin ninguna fila: sin vigente, sin historia y sin guardada", async () => {
    const { db } = baseCon([]);
    expect(await datosEdicionSenales(db, "1")).toEqual({ vigente: null, historia: [], guardada: null });
  });

  it("la vigente es la de mayor versión, con los valores como los escribe el dueño (coma decimal, sin ceros de sobra)", async () => {
    const { db, findFirst } = baseCon([fila(2), fila(1)]);
    const datos = await datosEdicionSenales(db, undefined);
    expect(findFirst).toHaveBeenCalledWith({ orderBy: { version: "desc" }, select: expect.objectContaining({ version: true }) });
    expect(datos.vigente).toEqual({
      version: 2,
      valores: { dividendoDiasAviso: "20", comisionPctAviso: "1,5", historiaDistanciaPctAviso: "12", puntasDiferenciaPctAviso: "2,25", puntasBandaPct: "10", puntasBandaToleranciaPct: "0,5" },
    });
  });

  it("la historia trae las últimas 20, de la más nueva a la más vieja, con fecha de Colombia, motivo y resumen", async () => {
    const { db, findMany } = baseCon([fila(2), fila(1, { dividendoDiasAviso: 15, comisionPctAviso: d("1.00"), puntasBandaToleranciaPct: d("0.00") })]);
    const datos = await datosEdicionSenales(db, undefined);
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ orderBy: { version: "desc" }, take: 20 }));
    expect(datos.historia.map((h) => h.version)).toEqual([2, 1]);
    expect(datos.historia[0]).toEqual({
      version: 2, creada: "11-ene-2027 18:41", motivo: "motivo ficticio 2", resumen: "Dividendo 20 días · Comisión 1,5 % · Historia 12 % · Puntas 2,25 % · Banda 10 % · Tolerancia 0,5 %",
    });
    expect(datos.historia[1]!.resumen).toBe("Dividendo 15 días · Comisión 1 % · Historia 12 % · Puntas 2,25 % · Banda 10 % · Tolerancia 0 %");
  });

  it("la historia no pide el autor ni el id: solo lo que la pantalla muestra", async () => {
    const { db, findMany } = baseCon([fila(2)]);
    await datosEdicionSenales(db, undefined);
    const select = (findMany.mock.calls[0]![0] as { select: Record<string, boolean> }).select;
    expect(Object.keys(select).sort()).toEqual(["comisionPctAviso", "creadaEn", "dividendoDiasAviso", "historiaDistanciaPctAviso", "motivo", "puntasBandaPct", "puntasBandaToleranciaPct", "puntasDiferenciaPctAviso", "version"]);
  });

  it.each([
    ["2", 2],
    ["1", 1],
    ["3", null],
    ["02", null],
    ["0", null],
    ["-1", null],
    ["2.0", null],
    ["abc", null],
    ["", null],
    [["2"], null],
    [undefined, null],
  ] as const)("?guardada=%j → %j (solo una versión de la historia)", async (entrada, esperado) => {
    const { db } = baseCon([fila(2), fila(1)]);
    expect((await datosEdicionSenales(db, entrada as string | string[] | undefined)).guardada).toBe(esperado);
  });

  it("un error de la base sube tal cual", async () => {
    const db = { umbralSenalVersion: { findFirst: vi.fn(async () => { throw new Error("sin base"); }), findMany: vi.fn(async () => []) } } as never;
    await expect(datosEdicionSenales(db, undefined)).rejects.toThrow("sin base");
  });
});

describe("valoresDe y resumenDe", () => {
  const u = { dividendoDiasAviso: 7, comisionPctAviso: 0.1, historiaDistanciaPctAviso: 50, puntasDiferenciaPctAviso: 20, puntasBandaPct: 1, puntasBandaToleranciaPct: 1 };
  it("los extremos de cada rango se escriben como en la ficha", () => {
    expect(valoresDe(u)).toEqual({ dividendoDiasAviso: "7", comisionPctAviso: "0,1", historiaDistanciaPctAviso: "50", puntasDiferenciaPctAviso: "20", puntasBandaPct: "1", puntasBandaToleranciaPct: "1" });
    expect(resumenDe(u)).toBe("Dividendo 7 días · Comisión 0,1 % · Historia 50 % · Puntas 20 % · Banda 1 % · Tolerancia 1 %");
  });
});
