// Las correcciones registradas del pedido final (correccion_precio_intradia) contra la base de PRUEBAS. Aquí se escribe como el dueño de la base
// de pruebas (que los disparadores de la inserción eximen): lo que la base le acota al rol inv_precios REAL (fuente, barra, día, instante,
// secuencia, precio anterior, la carrera) lo prueba, solo en el CI, tests/unit/produccion/roles-base.test.ts. Aquí: la forma de la tabla, sus CHECK,
// la unicidad, la llave y la solo inserción con la salida de la retención. Especies `FICTICIA`, fechas de 2027, precios como 1.000 y 990.
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { correrCicloIntradia } from "@/precios/intradia/ciclo";
import { depurarIntradia } from "@/precios/intradia/depurar";
import { preciosDelDia, ultimoPrecioIntradia } from "@/precios/intradia/leer";
import { leerVigentesDelDia } from "@/precios/intradia/vigente";
import type { Buscar } from "@/precios/yahoo";
import { limpiarEspecies } from "./apoyo/limpiar-especies";
import { haceMinutos } from "./apoyo/reloj-relativo";

const db = new PrismaClient();
const corrida = Date.now().toString(36).toUpperCase().slice(-5);
const cot = (texto: string): Date => new Date(`${texto.replace(" ", "T")}-05:00`);
const ids: string[] = [];

async function accion(sufijo: string): Promise<string> {
  const id = (await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: `FICTICIAC${sufijo}${corrida}`, nombre: "Ficticia SA", activo: true } })).id;
  ids.push(id);
  return id;
}
async function barra(instrumentoId: string, instante: Date, precio = "1000") {
  return db.precioIntradia.create({ data: { instrumentoId, instante, precio: new Prisma.Decimal(precio), fuente: "yahoo", conRetraso: true } });
}
const correccion = (b: { id: string; instante: Date }, secuencia: number, precioAnterior: string, precio: string, fuente = "yahoo") =>
  db.correccionPrecioIntradia.create({ data: { precioIntradiaId: b.id, instante: b.instante, secuencia, precioAnterior: new Prisma.Decimal(precioAnterior), precio: new Prisma.Decimal(precio), fuente } });

beforeAll(async () => {
  const base = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!base.endsWith("_test")) throw new Error(`Se negó a correr sobre «${base}»`);
});

afterAll(async () => {
  await limpiarEspecies(db, { instrumentos: ids, cargas: [] });
  await db.$disconnect();
});

describe("correccion_precio_intradia · la tabla", () => {
  it("guarda una corrección de 1.000 a 990 con la hora de observación de la base, y la barra original queda intacta", async () => {
    const id = await accion("T1");
    const b = await barra(id, cot("2027-02-09 11:00:00"));
    const c = await correccion(b, 1, "1000", "990");
    expect(c).toMatchObject({ secuencia: 1, fuente: "yahoo", precioIntradiaId: b.id });
    expect(c.instante.toISOString()).toBe(b.instante.toISOString());
    expect(c.precioAnterior.toString()).toBe("1000");
    expect(c.precio.toString()).toBe("990");
    expect(Math.abs(c.observadaEn.getTime() - Date.now())).toBeLessThan(60_000);
    expect((await db.precioIntradia.findUniqueOrThrow({ where: { id: b.id } })).precio.toString()).toBe("1000");
  });

  it("una cadena: la secuencia 2 de la misma barra entra; repetir la secuencia 1 no (unicidad por barra y secuencia)", async () => {
    const id = await accion("T2");
    const b = await barra(id, cot("2027-02-09 11:01:00"));
    await correccion(b, 1, "1000", "990");
    await correccion(b, 2, "990", "985");
    await expect(correccion(b, 1, "985", "980")).rejects.toMatchObject({ code: "P2002" });
    expect(await db.correccionPrecioIntradia.count({ where: { precioIntradiaId: b.id } })).toBe(2);
  });

  it("la misma secuencia en otra barra es otra cadena", async () => {
    const id = await accion("T3");
    const b1 = await barra(id, cot("2027-02-09 11:02:00"));
    const b2 = await barra(id, cot("2027-02-09 11:03:00"));
    await correccion(b1, 1, "1000", "990");
    await correccion(b2, 1, "1000", "990");
    expect(await db.correccionPrecioIntradia.count({ where: { precioIntradiaId: { in: [b1.id, b2.id] } } })).toBe(2);
  });

  it.each([
    ["el mismo precio que el anterior", 1, "1000", "1000", "yahoo", /correccion_precio_intradia_cambio_chk/],
    ["secuencia 0", 0, "1000", "990", "yahoo", /correccion_precio_intradia_secuencia_chk/],
    ["secuencia 11 (la cadena llega a 10)", 11, "1000", "990", "yahoo", /correccion_precio_intradia_secuencia_chk/],
    ["secuencia negativa", -1, "1000", "990", "yahoo", /correccion_precio_intradia_secuencia_chk/],
    ["un precio sobre el tope", 1, "1000", "10000001", "yahoo", /correccion_precio_intradia_precio_chk/],
    ["un precio no positivo", 1, "1000", "0", "yahoo", /correccion_precio_intradia_precio_chk/],
    ["un precio anterior sobre el tope", 1, "10000001", "990", "yahoo", /correccion_precio_intradia_precio_chk/],
    ["una fuente mal formada", 1, "1000", "990", "Yahoo Mal", /correccion_precio_intradia_fuente_chk/],
  ])("la base rechaza %s", async (_nombre, secuencia, anterior, nuevo, fuente, patron) => {
    const id = await accion(`K${ids.length}`);
    const b = await barra(id, cot("2027-02-09 12:00:00"));
    await expect(correccion(b, secuencia, anterior, nuevo, fuente)).rejects.toThrow(patron);
    expect(await db.correccionPrecioIntradia.count({ where: { precioIntradiaId: b.id } })).toBe(0);
  });

  it("la llave: una barra que no existe se rechaza, y una barra con correcciones no se borra (RESTRICT)", async () => {
    await expect(db.correccionPrecioIntradia.create({ data: { precioIntradiaId: "no-existe", instante: cot("2027-02-09 12:00:00"), secuencia: 1, precioAnterior: new Prisma.Decimal("1000"), precio: new Prisma.Decimal("990"), fuente: "yahoo" } })).rejects.toThrow();
    const id = await accion("F1");
    const b = await barra(id, cot("2027-02-09 12:01:00"));
    await correccion(b, 1, "1000", "990");
    await expect(db.$executeRawUnsafe(`DELETE FROM precio_intradia WHERE id = '${b.id}'`)).rejects.toThrow();
    expect(await db.precioIntradia.count({ where: { id: b.id } })).toBe(1);
  });
});

describe("correccion_precio_intradia · solo inserción y retención", () => {
  it("UPDATE nunca, ni siquiera el dueño sin la marca de corrección", async () => {
    const id = await accion("U1");
    const b = await barra(id, cot("2027-02-09 13:00:00"));
    const c = await correccion(b, 1, "1000", "990");
    await expect(db.$executeRawUnsafe(`UPDATE correccion_precio_intradia SET precio = 985 WHERE id = '${c.id}'`)).rejects.toThrow(/solo inserci/);
    expect((await db.correccionPrecioIntradia.findUniqueOrThrow({ where: { id: c.id } })).precio.toString()).toBe("990");
  });

  it("DELETE de una corrección reciente rechazado; solo sale la de más de 60 días, antes que su barra", async () => {
    const id = await accion("D1");
    // «Reciente» se mide contra el reloj de la base (now()): una barra de 2027 deja de serlo pasados 60 días de su fecha, así que es de hace 5 minutos.
    const reciente = await barra(id, haceMinutos(5));
    const cr = await correccion(reciente, 1, "1000", "990");
    await expect(db.$executeRawUnsafe(`DELETE FROM correccion_precio_intradia WHERE id = '${cr.id}'`)).rejects.toThrow(/solo inserci/);
    const vieja = await db.$queryRawUnsafe<Array<{ id: string; instante: Date }>>(
      `INSERT INTO precio_intradia (id, "instrumentoId", instante, precio, fuente, "conRetraso") VALUES ('cv-${corrida}', '${id}', date_trunc('minute', now() - interval '61 days'), 1000, 'yahoo', true) RETURNING id, instante`,
    );
    const v = vieja[0]!;
    const cv = await correccion(v, 1, "1000", "990");
    await expect(db.$executeRawUnsafe(`DELETE FROM precio_intradia WHERE id = '${v.id}'`)).rejects.toThrow(); // la llave: sus correcciones primero
    await db.$executeRawUnsafe(`DELETE FROM correccion_precio_intradia WHERE id = '${cv.id}'`);
    await db.$executeRawUnsafe(`DELETE FROM precio_intradia WHERE id = '${v.id}'`);
    expect(await db.precioIntradia.count({ where: { id: v.id } })).toBe(0);
    expect(await db.correccionPrecioIntradia.count({ where: { id: cr.id } })).toBe(1);
  });
});

describe("depurarIntradia · primero las correcciones, después las barras", () => {
  it("una barra de más de 60 días con sus correcciones sale entera (antes fallaba por la llave); lo reciente se queda", async () => {
    const id = await accion("R1");
    const reciente = await barra(id, haceMinutos(5)); // «reciente» frente al now() de la base: no una fecha de 2027, que pasados 60 días la depuración borraría
    await correccion(reciente, 1, "1000", "990");
    const viejas = await db.$queryRawUnsafe<Array<{ id: string; instante: Date }>>(
      `INSERT INTO precio_intradia (id, "instrumentoId", instante, precio, fuente, "conRetraso") VALUES ('dv-${corrida}', '${id}', date_trunc('minute', now() - interval '70 days'), 1000, 'yahoo', true) RETURNING id, instante`,
    );
    const vieja = viejas[0]!;
    await correccion(vieja, 1, "1000", "990");
    await correccion(vieja, 2, "990", "985");
    expect(await depurarIntradia(db, new Date(), 60)).toBeGreaterThanOrEqual(3);
    expect(await db.precioIntradia.count({ where: { id: vieja.id } })).toBe(0);
    expect(await db.correccionPrecioIntradia.count({ where: { precioIntradiaId: vieja.id } })).toBe(0);
    expect(await db.correccionPrecioIntradia.count({ where: { precioIntradiaId: reciente.id } })).toBe(1);
    expect(await depurarIntradia(db, new Date(), 60)).toBe(0);
  });
});

describe("correrCicloIntradia · el pedido final de punta a punta", () => {
  const AHORA = cot("2027-02-09 17:10:00");
  const segundos = (hhmmss: string): number => cot(`2027-02-09 ${hhmmss}`).getTime() / 1000;
  const yahoo = (barras: Array<[string, number]>, meta: Record<string, unknown> = {}): Buscar => async () =>
    new Response(JSON.stringify({ chart: { result: [{ meta: { currency: "COP", ...meta }, timestamp: barras.map(([h]) => segundos(h)), indicators: { quote: [{ close: barras.map(([, p]) => p), volume: barras.map(() => 5) }] } }] } }));
  const ciclo = (id: string, buscar: Buscar, final = true) =>
    correrCicloIntradia(db, { buscar, ahora: AHORA, urlYahoo: "https://query2.finance.yahoo.com", pausaMs: 0, dormir: async () => undefined, final, especies: async () => [{ id, nemotecnico: `FICTICIAC${corrida}ZZ` }] });

  it("FICTICIA-A guardada en 1.000 y Yahoo diciendo 990: la barra queda intacta, queda una corrección 1.000 → 990 con secuencia 1 y un segundo pedido no escribe nada", async () => {
    const id = await accion("P1");
    const b = await barra(id, cot("2027-02-09 11:00:00"), "1000");
    const meta = { regularMarketTime: segundos("16:59:58"), regularMarketPrice: 995 };
    const buscar = yahoo([["11:00:00", 990], ["15:59:00", 995]], meta);
    const r1 = await ciclo(id, buscar);
    expect(r1).toMatchObject({ codigo: 0, fallidas: [], barrasNuevas: 1, negociosNuevos: 1, pedidoFinal: { nuevas: 1, corregidas: 1, ausentes: 0 } });
    expect((await db.precioIntradia.findUniqueOrThrow({ where: { id: b.id } })).precio.toString()).toBe("1000");
    const cs = await db.correccionPrecioIntradia.findMany({ where: { precioIntradiaId: b.id } });
    expect(cs.map((c) => [c.secuencia, c.precioAnterior.toString(), c.precio.toString(), c.fuente])).toEqual([[1, "1000", "990", "yahoo"]]);
    expect(Math.abs(cs[0]!.observadaEn.getTime() - Date.now())).toBeLessThan(60_000);
    // la barra de las 15:59 y la meta de cierre quedan guardadas
    expect((await db.precioIntradia.findMany({ where: { instrumentoId: id }, orderBy: { instante: "asc" } })).map((f) => [f.instante.toISOString(), f.precio.toString()])).toEqual([
      [cot("2027-02-09 11:00:00").toISOString(), "1000"],
      [cot("2027-02-09 15:59:00").toISOString(), "995"],
    ]);
    expect(await db.precioNegocio.count({ where: { instrumentoId: id } })).toBe(1);
    // el segundo pedido final: nada nuevo
    const r2 = await ciclo(id, buscar);
    expect(r2).toMatchObject({ codigo: 0, barrasNuevas: 0, negociosNuevos: 0, pedidoFinal: { nuevas: 0, corregidas: 0, ausentes: 0 } });
    expect(await db.correccionPrecioIntradia.count({ where: { precioIntradiaId: b.id } })).toBe(1);
  });

  it("si Yahoo corrige otra vez (985), la cadena sigue: 990 → 985 con secuencia 2", async () => {
    const id = await accion("P2");
    const b = await barra(id, cot("2027-02-09 11:00:00"), "1000");
    await ciclo(id, yahoo([["11:00:00", 990]]));
    const r = await ciclo(id, yahoo([["11:00:00", 985]]));
    expect(r.pedidoFinal).toEqual({ nuevas: 0, corregidas: 1, ausentes: 0 });
    const cs = await db.correccionPrecioIntradia.findMany({ where: { precioIntradiaId: b.id }, orderBy: { secuencia: "asc" } });
    expect(cs.map((c) => [c.secuencia, c.precioAnterior.toString(), c.precio.toString()])).toEqual([[1, "1000", "990"], [2, "990", "985"]]);
  });

  it("una barra guardada que Yahoo ya no publica solo se cuenta: no se borra ni se corrige", async () => {
    const id = await accion("P3");
    await barra(id, cot("2027-02-09 11:00:00"), "1000");
    await barra(id, cot("2027-02-09 11:01:00"), "1001");
    const r = await ciclo(id, yahoo([["11:00:00", 1000]]));
    expect(r.pedidoFinal).toEqual({ nuevas: 0, corregidas: 0, ausentes: 1 });
    expect(await db.precioIntradia.count({ where: { instrumentoId: id } })).toBe(2);
    expect(await db.correccionPrecioIntradia.count({ where: { precioIntradia: { instrumentoId: id } } })).toBe(0);
  });

  it("sin la opción final, un precio distinto no se corrige (la primera barra que llegó se queda)", async () => {
    const id = await accion("P4");
    const b = await barra(id, cot("2027-02-09 11:00:00"), "1000");
    const r = await ciclo(id, yahoo([["11:00:00", 990]]), false);
    expect(r).toMatchObject({ codigo: 0, barrasNuevas: 0 });
    expect(r.pedidoFinal).toBeUndefined();
    expect(await db.correccionPrecioIntradia.count({ where: { precioIntradiaId: b.id } })).toBe(0);
  });
});

describe("lectores del precio vigente (con la base real)", () => {
  const HOY = new Date("2027-02-09T00:00:00Z");

  it("leerVigentesDelDia: el precio de la última corrección, la secuencia y las barras de otro día fuera", async () => {
    const id = await accion("V1");
    const b1 = await barra(id, cot("2027-02-09 11:00:00"), "1000");
    const b2 = await barra(id, cot("2027-02-09 11:01:00"), "1001");
    await barra(id, cot("2027-02-08 11:00:00"), "900");
    await correccion(b1, 1, "1000", "990");
    await correccion(b1, 2, "990", "985");
    const v = await leerVigentesDelDia(db, id, HOY);
    expect(v.map((x) => [x.id, x.precio.toString(), x.secuencia])).toEqual([[b1.id, "985", 2], [b2.id, "1001", 0]]);
  });

  it("ultimoPrecioIntradia y preciosDelDia leen el vigente; la barra original sigue en la base", async () => {
    const id = await accion("V2");
    const b = await barra(id, cot("2027-02-09 15:59:00"), "1000");
    const antes = await barra(id, cot("2027-02-09 15:58:00"), "1000");
    await correccion(b, 1, "1000", "990");
    const ultimo = await ultimoPrecioIntradia(db, id);
    expect([ultimo!.instante.toISOString(), ultimo!.precio.toString(), ultimo!.conRetraso]).toEqual([cot("2027-02-09 15:59:00").toISOString(), "990", true]);
    expect((await preciosDelDia(db, id, "2027-02-09")).map((p) => p.precio.toString())).toEqual(["1000", "990"]);
    expect((await db.precioIntradia.findUniqueOrThrow({ where: { id: b.id } })).precio.toString()).toBe("1000");
    expect(antes.id).not.toBe(b.id);
  });
});
