// D-039 E2' A1 · contrato del lector de historia de las señales (spec §1c:130-136, E2-GATE1 D4), SIN base: un tx falso captura los argumentos
// de `precioCierre.findMany` y se comparan EXACTOS (`toEqual`). «Los últimos 250 cierres» = orderBy fecha DESC + take 250 y luego orden ascendente en memoria.
// Con controles positivos: el mismo comparador contra un `where` sin `fuente`, y contra asc + take, da distinto. Rojo primero (el módulo aún no existe). Datos FICTICIOS.
import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { FUENTE } from "@/precios/guardar";
import { MINIMO_CIERRES_TENDENCIA } from "@/operar/senales/tendencia";
import { leerCierresDeSenales } from "@/operar/senales-servidor/leer-historia";

const ID = "inst-ficticio-1";
const HOY = new Date("2027-06-15T00:00:00.000Z");
const DIA_MS = 86_400_000;

interface Fila { readonly fecha: Date; readonly precio: Prisma.Decimal; readonly estado: "VERIFICADO" | "NO_VERIFICADO" }
interface Args { readonly where?: unknown; readonly select?: unknown; readonly orderBy?: unknown; readonly take?: number }

/** Lo que se espera que el lector le pida a la base, armado desde la constante de la fuente (nunca el literal). */
const ESPERADO = {
  where: { instrumentoId: ID, fuente: FUENTE, reemplazadoEn: null, moneda: "COP", fecha: { lte: HOY } },
  select: { fecha: true, precio: true, estado: true },
  orderBy: [{ fecha: "desc" }],
  take: 250,
} as const;
/** `orderBy` puede ser un objeto o una lista de uno: se compara siempre como lista. */
const comoLista = (o: unknown): unknown => (Array.isArray(o) ? o : [o]);

/** 300 cierres ficticios, uno por día (consecutivos), el más nuevo en HOY; el precio sube con la fecha. */
const filas = (n: number): Fila[] =>
  Array.from({ length: n }, (_, i) => ({ fecha: new Date(HOY.getTime() - i * DIA_MS), precio: new Prisma.Decimal(1000 + (n - i)), estado: i % 7 === 0 ? ("VERIFICADO" as const) : ("NO_VERIFICADO" as const) }));

/** Un tx falso: SOLO `precioCierre.findMany` (cualquier otra cosa lanza), que captura los argumentos y los aplica (orderBy fecha y take) sobre `datos`. */
function txFalso(datos: readonly Fila[]) {
  const capturados: Args[] = [];
  const findMany = vi.fn(async (args: Args): Promise<Fila[]> => {
    capturados.push(args);
    const orden = comoLista(args.orderBy) as ReadonlyArray<{ fecha?: "asc" | "desc" }>;
    const dir = orden[0]?.fecha ?? "asc";
    const ordenadas = [...datos].sort((a, b) => (dir === "desc" ? b.fecha.getTime() - a.fecha.getTime() : a.fecha.getTime() - b.fecha.getTime()));
    return typeof args.take === "number" ? ordenadas.slice(0, args.take) : ordenadas;
  });
  const tx = new Proxy({ precioCierre: { findMany } }, {
    get: (objetivo, clave) => {
      if (clave in objetivo) return objetivo[clave as keyof typeof objetivo];
      throw new Error(`el lector tocó tx.${String(clave)}: solo puede leer precioCierre`);
    },
  });
  return { tx: tx as never, capturados, findMany };
}

describe("lector de historia de las señales · lo que le pide a la base", () => {
  it("pide exactamente: fuente de guardar.ts, vigente, COP, hasta hoy, fecha/precio/estado, fecha DESC y 250", async () => {
    const { tx, capturados, findMany } = txFalso(filas(300));
    await leerCierresDeSenales(tx, ID, HOY);
    expect(findMany).toHaveBeenCalledTimes(1);
    const a = capturados[0]!;
    expect(a.where).toEqual(ESPERADO.where);
    expect(a.select).toEqual(ESPERADO.select);
    expect(comoLista(a.orderBy)).toEqual(ESPERADO.orderBy);
    expect(a.take).toBe(ESPERADO.take);
    expect(a.take).toBe(MINIMO_CIERRES_TENDENCIA);
  });

  it("la fuente del filtro es la constante exportada de guardar.ts (no un literal aparte) y el `where` no lleva filtro de estado", async () => {
    const { tx, capturados } = txFalso(filas(10));
    await leerCierresDeSenales(tx, ID, HOY);
    const where = capturados[0]!.where as Record<string, unknown>;
    expect(where.fuente).toBe(FUENTE);
    expect(Object.keys(where).sort()).toEqual(["fecha", "fuente", "instrumentoId", "moneda", "reemplazadoEn"]);
    expect(Object.keys(where)).not.toContain("estado");
  });

  it("CONTROL POSITIVO · el mismo comparador contra un `where` SIN fuente da distinto", () => {
    const { fuente: _fuente, ...sinFuente } = ESPERADO.where;
    expect(() => expect(sinFuente).toEqual(ESPERADO.where)).toThrow();
    // y contra uno con otra fuente, o sin moneda, o sin reemplazadoEn:
    expect(() => expect({ ...ESPERADO.where, fuente: "otra" }).toEqual(ESPERADO.where)).toThrow();
    const { moneda: _m, ...sinMoneda } = ESPERADO.where;
    expect(() => expect(sinMoneda).toEqual(ESPERADO.where)).toThrow();
    const { reemplazadoEn: _r, ...sinReemplazo } = ESPERADO.where;
    expect(() => expect(sinReemplazo).toEqual(ESPERADO.where)).toThrow();
  });

  it("CONTROL D4 · asc + take no es lo esperado (tomaría los 250 más VIEJOS)", () => {
    expect(() => expect(comoLista([{ fecha: "asc" }])).toEqual(ESPERADO.orderBy)).toThrow();
    expect(() => expect({ orderBy: [{ fecha: "asc" }], take: 250 }).toEqual({ orderBy: ESPERADO.orderBy, take: 250 })).toThrow();
  });
});

describe("lector de historia de las señales · lo que devuelve", () => {
  it("de 300 filas pide los 250 más nuevos y los devuelve ASCENDENTES, uno por día, con `dia` AAAA-MM-DD y precio Decimal", async () => {
    const datos = filas(300);
    const { tx } = txFalso(datos);
    const r = await leerCierresDeSenales(tx, ID, HOY);
    expect(r.cierres).toHaveLength(250);
    const dias = r.cierres.map((c) => c.dia);
    expect(dias).toEqual([...dias].sort());
    expect(new Set(dias).size).toBe(250);
    expect(dias[249]).toBe("2027-06-15");
    expect(dias[0]).toBe(new Date(HOY.getTime() - 249 * DIA_MS).toISOString().slice(0, 10));
    expect(r.cierres[0]!.precio).toBeInstanceOf(Prisma.Decimal);
    // El más viejo de la ventana es el de i = 249; el precio de i es 1000 + (300 - i).
    expect(r.cierres[0]!.precio.toFixed()).toBe("1051");
    expect(r.cierres[249]!.precio.toFixed()).toBe("1300");
  });

  it("`noVerificados` cuenta solo sobre la ventana devuelta (la misma de la tendencia)", async () => {
    const datos = filas(300);
    const { tx } = txFalso(datos);
    const r = await leerCierresDeSenales(tx, ID, HOY);
    const ventana = [...datos].sort((a, b) => b.fecha.getTime() - a.fecha.getTime()).slice(0, 250);
    expect(r.noVerificados).toBe(ventana.filter((f) => f.estado === "NO_VERIFICADO").length);
    expect(r.noVerificados).not.toBe(datos.filter((f) => f.estado === "NO_VERIFICADO").length);
    expect(r.noVerificados).toBeLessThanOrEqual(r.cierres.length);
  });

  it("sin filas: cierres vacíos y cero no verificados (no lanza)", async () => {
    const { tx } = txFalso([]);
    expect(await leerCierresDeSenales(tx, ID, HOY)).toEqual({ cierres: [], noVerificados: 0 });
  });

  it("con menos de 250 devuelve las que hay, ascendentes", async () => {
    const { tx } = txFalso(filas(5));
    const r = await leerCierresDeSenales(tx, ID, HOY);
    expect(r.cierres.map((c) => c.dia)).toEqual(["2027-06-11", "2027-06-12", "2027-06-13", "2027-06-14", "2027-06-15"]);
  });

  it("un fallo de la base sube tal cual (no se traga)", async () => {
    const tx = { precioCierre: { findMany: async () => { throw new Error("base caída ficticia"); } } } as never;
    await expect(leerCierresDeSenales(tx, ID, HOY)).rejects.toThrow("base caída ficticia");
  });
});
