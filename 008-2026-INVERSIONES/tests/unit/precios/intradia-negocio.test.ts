// El último negocio de la meta de Yahoo, guardado en precio_negocio: guardarNegocio (filtro de día y de futuro, sin duplicar),
// la depuración de las dos tablas, el ciclo (cuenta los negocios y el código 6 los mira) y el reporte. Con una base falsa y
// respuestas fijas inventadas (sin red). Fechas de 2027, especies FICTICIA y precios como 1.000 y 990.
import { Prisma, type PrismaClient } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { correrCicloIntradia } from "@/precios/intradia/ciclo";
import { depurarIntradia } from "@/precios/intradia/depurar";
import { FUENTE_NEGOCIO, guardarNegocio } from "@/precios/intradia/guardar";
import { reporteCiclo } from "@/precios/intradia/reporte";

const cot = (texto: string): Date => new Date(`${texto.replace(" ", "T")}-05:00`);
const AHORA = cot("2027-02-09 11:50:00");

interface LlamadaCrear { data: Array<Record<string, unknown>>; skipDuplicates?: boolean }
function dbDeNegocio(cuenta = (d: readonly unknown[]) => d.length) {
  const llamadas: LlamadaCrear[] = [];
  const db = { precioNegocio: { createMany: async (a: LlamadaCrear) => (llamadas.push(a), { count: cuenta(a.data) }) } } as unknown as Pick<PrismaClient, "precioNegocio">;
  return { db, llamadas };
}

describe("guardarNegocio", () => {
  it("guarda el negocio con la fuente yahoo:negocio, su instante con segundos y el precio exacto, sin duplicar (skipDuplicates)", async () => {
    const { db, llamadas } = dbDeNegocio();
    const instante = cot("2027-02-09 11:47:23");
    expect(await guardarNegocio(db, "id-ficticio-1", { instante, precio: "990" }, AHORA)).toBe(1);
    expect(llamadas).toHaveLength(1);
    expect(llamadas[0]!.skipDuplicates).toBe(true);
    expect(llamadas[0]!.data).toHaveLength(1);
    expect(llamadas[0]!.data[0]).toMatchObject({ instrumentoId: "id-ficticio-1", instante, fuente: "yahoo:negocio" });
    expect(llamadas[0]!.data[0]!.precio).toEqual(new Prisma.Decimal("990"));
    expect(FUENTE_NEGOCIO).toBe("yahoo:negocio");
  });

  it("devuelve cuántas eran nuevas: si ya estaba, 0", async () => {
    const { db } = dbDeNegocio(() => 0);
    expect(await guardarNegocio(db, "id-ficticio-1", { instante: cot("2027-02-09 11:47:23"), precio: "990" }, AHORA)).toBe(0);
  });

  it.each([
    ["de ayer", cot("2027-02-08 15:59:00")],
    ["del futuro", cot("2027-02-09 11:50:01")],
    ["de mañana", cot("2027-02-10 00:00:00")],
  ])("un negocio %s no llega a la base (el disparador rechazaría la fila)", async (_c, instante) => {
    const { db, llamadas } = dbDeNegocio();
    expect(await guardarNegocio(db, "id-ficticio-1", { instante, precio: "990" }, AHORA)).toBe(0);
    expect(llamadas).toEqual([]);
  });

  it("el borde: justo en ahora entra; las 00:00:00 de hoy en Colombia son de hoy", async () => {
    const { db, llamadas } = dbDeNegocio();
    await guardarNegocio(db, "id-ficticio-1", { instante: AHORA, precio: "990" }, AHORA);
    await guardarNegocio(db, "id-ficticio-1", { instante: cot("2027-02-09 00:00:00"), precio: "990" }, AHORA);
    expect(llamadas).toHaveLength(2);
  });
});

describe("depurarIntradia · también precio_negocio", () => {
  const fakeDb = (barras: number, negocios: number) => {
    const cortes: Record<string, Date> = {};
    const tx = {
      correccionPrecioIntradia: { deleteMany: async () => ({ count: 0 }) },
      precioIntradia: { deleteMany: async (a: { where: { instante: { lt: Date } } }) => ((cortes.barras = a.where.instante.lt), { count: barras }) },
      precioNegocio: { deleteMany: async (a: { where: { instante: { lt: Date } } }) => ((cortes.negocios = a.where.instante.lt), { count: negocios }) },
    };
    const db = { $transaction: async (f: (t: typeof tx) => Promise<unknown>) => f(tx) } as unknown as Pick<PrismaClient, "$transaction">;
    return { db, cortes };
  };

  it("borra lo viejo de las dos tablas con el mismo corte y devuelve el total", async () => {
    const { db, cortes } = fakeDb(5, 2);
    expect(await depurarIntradia(db, AHORA, 60)).toBe(7);
    expect(cortes.negocios).toEqual(cortes.barras);
    expect(cortes.negocios!.getTime()).toBe(AHORA.getTime() - 60 * 86_400_000 - 3_600_000);
  });

  it("con menos de 60 días se niega antes de tocar ninguna de las dos", async () => {
    const { db, cortes } = fakeDb(1, 1);
    await expect(depurarIntradia(db, AHORA, 59)).rejects.toThrow(RangeError);
    expect(cortes).toEqual({});
  });
});

describe("correrCicloIntradia · negocio de la meta", () => {
  // Sin calendario (año no cubierto) y pasadas las 10:30: es el caso del código 6 si no hay NINGÚN dato de hoy.
  const base = { calendarioBvc: { findMany: async () => [] }, simboloPrecio: { findFirst: async () => null } };
  const especies = [{ id: "id-ficticio-1", nemotecnico: "FICTICIAZZ1" }];
  const respuesta = (barras: number[], meta: Record<string, unknown> = {}) =>
    new Response(JSON.stringify({ chart: { result: [{ meta: { currency: "COP", ...meta }, timestamp: barras, indicators: { quote: [{ close: barras.map(() => 1000), volume: barras.map(() => 5) }] } }] } }), { status: 200 });
  const corre = (db: unknown, buscar: () => Promise<Response>, extra: Record<string, unknown> = {}) =>
    correrCicloIntradia(db as PrismaClient, { buscar, ahora: AHORA, urlYahoo: "https://query2.finance.yahoo.com", pausaMs: 0, especies: async () => especies, guardar: async (_id, b) => b.length, ...extra });
  const metaHoy = { regularMarketTime: AHORA.getTime() / 1000 - 180, regularMarketPrice: 990 };

  it("una especie sin barras y con meta de hoy: se guarda el negocio, se cuenta y el día NO sale con 6", async () => {
    const guardados: Array<{ id: string; precio: string; instante: Date }> = [];
    const r = await corre(base, async () => respuesta([], metaHoy), { guardarNegocio: async (id: string, n: { precio: string; instante: Date }) => (guardados.push({ id, ...n }), 1) });
    expect(guardados).toEqual([{ id: "id-ficticio-1", precio: "990", instante: new Date(metaHoy.regularMarketTime * 1000) }]);
    expect(r).toMatchObject({ codigo: 0, barrasNuevas: 0, negociosNuevos: 1, sinBarras: 1, fallidas: [] });
    expect(r.avisos).toEqual([]);
  });

  it("sin barras y sin meta, en un año sin calendario: sigue siendo el código 6 (posible día no hábil)", async () => {
    const r = await corre(base, async () => respuesta([]));
    expect(r).toMatchObject({ codigo: 6, negociosNuevos: 0 });
  });

  it("con una meta de ayer tampoco hay dato de hoy: código 6 y no se guarda nada", async () => {
    let llamadas = 0;
    const meta = { regularMarketTime: cot("2027-02-08 15:59:00").getTime() / 1000, regularMarketPrice: 990 };
    const r = await corre(base, async () => respuesta([], meta), { guardarNegocio: async () => (llamadas += 1, 1) });
    expect(r.codigo).toBe(6);
    expect(llamadas).toBe(0);
  });

  it("barras y negocio en la misma respuesta: se guardan los dos y se cuentan aparte", async () => {
    const r = await corre(base, async () => respuesta([AHORA.getTime() / 1000 - 600], metaHoy), { guardarNegocio: async () => 1 });
    expect(r).toMatchObject({ codigo: 0, barrasNuevas: 1, negociosNuevos: 1, sinBarras: 0 });
  });

  it("si el negocio ya estaba guardado, cuenta 0 nuevos", async () => {
    const r = await corre(base, async () => respuesta([], metaHoy), { guardarNegocio: async () => 0 });
    expect(r).toMatchObject({ negociosNuevos: 0, codigo: 0 });
  });

  it("por omisión guarda con precioNegocio.createMany (fuente yahoo:negocio, skipDuplicates) y con el reloj del ciclo", async () => {
    const llamadas: LlamadaCrear[] = [];
    const db = { ...base, precioNegocio: { createMany: async (a: LlamadaCrear) => (llamadas.push(a), { count: 1 }) } };
    const r = await corre(db, async () => respuesta([], metaHoy));
    expect(r.negociosNuevos).toBe(1);
    expect(llamadas).toHaveLength(1);
    expect(llamadas[0]!.skipDuplicates).toBe(true);
    expect(llamadas[0]!.data[0]).toMatchObject({ instrumentoId: "id-ficticio-1", fuente: "yahoo:negocio" });
  });

  it("sin meta no toca precioNegocio (una base sin ese delegado no se rompe)", async () => {
    const r = await corre(base, async () => respuesta([AHORA.getTime() / 1000 - 600]));
    expect(r).toMatchObject({ codigo: 0, negociosNuevos: 0, barrasNuevas: 1 });
  });

  it("un fallo de la base al guardar el negocio se propaga, como el de las barras", async () => {
    await expect(corre(base, async () => respuesta([], metaHoy), { guardarNegocio: async () => { throw new Error("base caída"); } })).rejects.toThrow("base caída");
  });
});

describe("correrCicloIntradia · un rechazo de la base en una especie no corta el ciclo", () => {
  const base = { calendarioBvc: { findMany: async () => [] }, simboloPrecio: { findFirst: async () => null } };
  const tres = [1, 2, 3].map((k) => ({ id: `id-ficticio-${k}`, nemotecnico: `FICTICIAZZ${k}` }));
  const respuesta = () => new Response(JSON.stringify({ chart: { result: [{ meta: { currency: "COP", regularMarketTime: AHORA.getTime() / 1000 - 180, regularMarketPrice: 990 }, timestamp: [AHORA.getTime() / 1000 - 600], indicators: { quote: [{ close: [1000], volume: [5] }] } }] } }), { status: 200 });
  const rechazo = (mensaje: string, code?: string) => Object.assign(new Error(mensaje), code === undefined ? {} : { code });
  const corre = (extra: Record<string, unknown>) =>
    correrCicloIntradia(base as unknown as PrismaClient, { buscar: async () => respuesta(), ahora: AHORA, urlYahoo: "https://query2.finance.yahoo.com", pausaMs: 0, especies: async () => tres, ...extra });

  it("el disparador rechaza el negocio de la especie 2: va a fallidas con DATO_RECHAZADO_BASE (sin valores) y las otras dos se guardan", async () => {
    const vistos: string[] = [];
    const r = await corre({
      guardar: async (id: string, b: readonly unknown[]) => (vistos.push(`barras:${id}`), b.length),
      guardarNegocio: async (id: string) => {
        if (id === "id-ficticio-2") throw rechazo("precio_negocio: no hay negocios del futuro (990)");
        vistos.push(`negocio:${id}`);
        return 1;
      },
    });
    expect(r.fallidas).toEqual([{ instrumentoId: "id-ficticio-2", codigo: "DATO_RECHAZADO_BASE" }]);
    expect(JSON.stringify(r)).not.toMatch(/990|futuro/);
    expect(vistos).toEqual(["barras:id-ficticio-1", "negocio:id-ficticio-1", "barras:id-ficticio-2", "barras:id-ficticio-3", "negocio:id-ficticio-3"]);
    expect(r).toMatchObject({ codigo: 3, peticiones: 3, negociosNuevos: 2, barrasNuevas: 3 });
  });

  it("también el rechazo de las barras (check_violation, código P2004 de Prisma) deja seguir con las demás", async () => {
    const r = await corre({
      guardar: async (id: string, b: readonly unknown[]) => {
        if (id === "id-ficticio-1") throw rechazo("Check constraint failed: precio_intradia_precio_chk", "P2004");
        return b.length;
      },
      guardarNegocio: async () => 1,
    });
    expect(r.fallidas).toEqual([{ instrumentoId: "id-ficticio-1", codigo: "DATO_RECHAZADO_BASE" }]);
    expect(r).toMatchObject({ codigo: 3, barrasNuevas: 2, negociosNuevos: 2 });
  });

  it("si TODAS las especies son rechazadas es un fallo de datos (8), no un bloqueo", async () => {
    const r = await corre({ guardar: async () => { throw rechazo("precio_intradia: no hay precios del futuro"); }, guardarNegocio: async () => 1 });
    expect(r.codigo).toBe(8);
  });

  it("un fallo que no es un rechazo (la base caída) sigue cortando el ciclo", async () => {
    await expect(corre({ guardar: async () => { throw rechazo("Can't reach database server", "P1001"); }, guardarNegocio: async () => 1 })).rejects.toThrow("database server");
  });
});

describe("reporteCiclo · negocios nuevos", () => {
  it("la primera línea suma «N negocios nuevos» después de las barras, solo conteos", () => {
    const r = { codigo: 0 as const, especies: 3, peticiones: 3, barrasNuevas: 12, negociosNuevos: 2, sinBarras: 1, fallidas: [], sinCalendario: false, avisos: [] };
    expect(reporteCiclo(r).lineas[0]).toBe("Intradía: 3 especies, 3 peticiones, 12 barras nuevas, 2 negocios nuevos, 1 especies sin barras.");
  });
});
