// El último negocio de la meta de Yahoo (precio_negocio) contra la base de PRUEBAS, con un Yahoo FALSO de respuestas fijas e
// inventadas (sin red): el camino único de escritura (sin duplicar), la solo inserción con la salida de la retención, las CHECK, la
// llave de la especie y el ciclo de punta a punta. Aquí se escribe como el dueño de la base de pruebas (que los disparadores de la
// inserción eximen); lo que la base le acota al rol inv_precios REAL (fuente, hora de traída, día, futuro) lo prueba, solo en el CI,
// tests/unit/produccion/roles-base.test.ts. Especies `FICTICIA`, fechas de 2027, precios como 1.000 y 990.
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { correrCicloIntradia } from "@/precios/intradia/ciclo";
import { depurarIntradia } from "@/precios/intradia/depurar";
import { guardarNegocio } from "@/precios/intradia/guardar";
import type { Buscar } from "@/precios/yahoo";
import { limpiarEspecies } from "./apoyo/limpiar-especies";
import { haceMinutos } from "./apoyo/reloj-relativo";

const db = new PrismaClient();
const corrida = Date.now().toString(36).toUpperCase().slice(-5);
const cot = (texto: string): Date => new Date(`${texto.replace(" ", "T")}-05:00`);
const AHORA = cot("2027-02-09 11:50:00");
const ids: string[] = [];

async function accion(sufijo: string): Promise<string> {
  const id = (await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: `FICTICIAN${sufijo}${corrida}`, nombre: "Ficticia SA", activo: true } })).id;
  ids.push(id);
  return id;
}
const filas = (instrumentoId: string) => db.precioNegocio.findMany({ where: { instrumentoId }, orderBy: { instante: "asc" } });
const negocio = (hhmmss: string, precio: string, dia = "2027-02-09") => ({ instante: cot(`${dia} ${hhmmss}`), precio });

beforeAll(async () => {
  const base = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!base.endsWith("_test")) throw new Error(`Se negó a correr sobre «${base}»`);
});

afterAll(async () => {
  await limpiarEspecies(db, { instrumentos: ids, cargas: [] });
  await db.$disconnect();
});

describe("precio_negocio · camino único y sin duplicados", () => {
  it("guarda el negocio con la fuente yahoo:negocio, su hora exacta (con segundos), el precio exacto y la hora de traída de la base", async () => {
    const id = await accion("G1");
    expect(await guardarNegocio(db, id, negocio("11:47:23", "990.5"), AHORA)).toBe(1);
    const [f, ...resto] = await filas(id);
    expect(resto).toEqual([]);
    expect(f).toMatchObject({ fuente: "yahoo:negocio" });
    expect(f!.instante.toISOString()).toBe(cot("2027-02-09 11:47:23").toISOString());
    expect(f!.precio.toString()).toBe("990.5");
    expect(Math.abs(f!.traidoEn.getTime() - Date.now())).toBeLessThan(60_000);
  });

  it("traer el mismo instante otra vez no duplica ni cambia el precio (el primero gana); otro instante sí entra", async () => {
    const id = await accion("G2");
    await guardarNegocio(db, id, negocio("11:47:23", "1000"), AHORA);
    expect(await guardarNegocio(db, id, negocio("11:47:23", "990"), AHORA)).toBe(0);
    expect(await guardarNegocio(db, id, negocio("11:49:02", "990"), AHORA)).toBe(1);
    expect((await filas(id)).map((f) => f.precio.toString())).toEqual(["1000", "990"]);
  });

  it("el mismo negocio de dos especies distintas entra para las dos", async () => {
    const a = await accion("G3");
    const b = await accion("G4");
    await guardarNegocio(db, a, negocio("11:47:23", "10"), AHORA);
    expect(await guardarNegocio(db, b, negocio("11:47:23", "10"), AHORA)).toBe(1);
  });

  it("uno de ayer o del futuro no llega a la base", async () => {
    const id = await accion("G5");
    expect(await guardarNegocio(db, id, negocio("15:59:00", "10", "2027-02-08"), AHORA)).toBe(0);
    expect(await guardarNegocio(db, id, negocio("11:50:01", "10"), AHORA)).toBe(0);
    expect(await filas(id)).toEqual([]);
  });
});

describe("precio_negocio · solo inserción, CHECK y llave", () => {
  it("la base no deja editar una fila ni borrar una reciente", async () => {
    const id = await accion("S1");
    await guardarNegocio(db, id, negocio("11:47:23", "10"), AHORA);
    // «Reciente» se mide contra el reloj de la base (now()): la fila de 2027 deja de ser reciente pasados 60 días de su fecha, así que se
    // añade una de hace 5 minutos del reloj real, que siempre lo es. El DELETE filtra por especie, no por fila ni por edad: se rechaza
    // entero si una sola fila de la especie está protegida, así que aquí lo frena la nueva.
    await db.precioNegocio.create({ data: { instrumentoId: id, instante: haceMinutos(5), precio: 12, fuente: "yahoo:negocio" } });
    await expect(db.$executeRawUnsafe(`UPDATE precio_negocio SET precio = 11 WHERE "instrumentoId" = '${id}'`)).rejects.toThrow(/solo inserci/);
    await expect(db.$executeRawUnsafe(`DELETE FROM precio_negocio WHERE "instrumentoId" = '${id}'`)).rejects.toThrow(/solo inserci|retenci/);
    expect(await filas(id)).toHaveLength(2);
  });

  it("solo deja borrar lo de más de 60 días, y depurarIntradia lo hace (junto con las barras) devolviendo el total", async () => {
    const id = await accion("S2");
    const hace = (dias: number) => new Date(Date.now() - dias * 86_400_000);
    await db.precioNegocio.createMany({
      data: [
        { instrumentoId: id, instante: hace(61), precio: 10, fuente: "yahoo:negocio" },
        { instrumentoId: id, instante: hace(59), precio: 11, fuente: "yahoo:negocio" },
      ],
    });
    await expect(db.$executeRawUnsafe(`DELETE FROM precio_negocio WHERE "instrumentoId" = '${id}' AND instante > now() - interval '60 days'`)).rejects.toThrow();
    expect(await depurarIntradia(db, new Date(), 60)).toBeGreaterThanOrEqual(1);
    expect((await filas(id)).map((f) => f.precio.toString())).toEqual(["11"]);
  });

  it("CHECK: el precio es positivo y no pasa el tope; la fuente tiene la forma de siempre", async () => {
    const id = await accion("C1");
    const dato = { instrumentoId: id, instante: cot("2027-02-09 11:47:23"), fuente: "yahoo:negocio" };
    await expect(db.precioNegocio.create({ data: { ...dato, precio: 0 } })).rejects.toThrow();
    await expect(db.precioNegocio.create({ data: { ...dato, precio: 10_000_001 } })).rejects.toThrow();
    await expect(db.precioNegocio.create({ data: { ...dato, precio: 1, fuente: "" } })).rejects.toThrow();
    await expect(db.precioNegocio.create({ data: { ...dato, precio: 1, fuente: "Yahoo Negocio" } })).rejects.toThrow();
    expect(await filas(id)).toEqual([]);
  });

  it("la llave de la especie es RESTRICT: una especie con negocios no se borra", async () => {
    const id = await accion("F1");
    await guardarNegocio(db, id, negocio("11:47:23", "10"), AHORA);
    await expect(db.instrumento.delete({ where: { id } })).rejects.toThrow();
    await expect(db.precioNegocio.create({ data: { instrumentoId: "no-existe", instante: cot("2027-02-09 11:47:23"), precio: 1, fuente: "yahoo:negocio" } })).rejects.toThrow();
  });
});

describe("correrCicloIntradia · el negocio de la meta de punta a punta", () => {
  const meta = (hhmmss: string, precio: number) => ({ regularMarketTime: cot(`2027-02-09 ${hhmmss}`).getTime() / 1000, regularMarketPrice: precio });
  const yahoo = (barras: number[], m: Record<string, unknown>): Buscar => async () =>
    new Response(JSON.stringify({ chart: { result: [{ meta: { currency: "COP", ...m }, timestamp: barras, indicators: { quote: [{ close: barras.map(() => 1000), volume: barras.map(() => 5) }] } }] } }));
  const ciclo = (id: string, buscar: Buscar) =>
    correrCicloIntradia(db, { buscar, ahora: AHORA, urlYahoo: "https://query2.finance.yahoo.com", pausaMs: 0, dormir: async () => undefined, especies: async () => [{ id, nemotecnico: `FICTICIAN${corrida}ZZ` }] });

  it("FICTICIA sin barras y con meta de hoy: queda el negocio, el ciclo lo cuenta y repetirlo no duplica", async () => {
    const id = await accion("Y1");
    const buscar = yahoo([], meta("11:47:23", 990));
    expect(await ciclo(id, buscar)).toMatchObject({ codigo: 0, barrasNuevas: 0, negociosNuevos: 1, sinBarras: 1 });
    expect(await ciclo(id, buscar)).toMatchObject({ codigo: 0, barrasNuevas: 0, negociosNuevos: 0 });
    const guardadas = await filas(id);
    expect(guardadas.map((f) => [f.instante.toISOString(), f.precio.toString(), f.fuente])).toEqual([[cot("2027-02-09 11:47:23").toISOString(), "990", "yahoo:negocio"]]);
    expect(await db.precioIntradia.count({ where: { instrumentoId: id } })).toBe(0);
  });

  it("una meta de otro día no se guarda", async () => {
    const id = await accion("Y2");
    const ayer = { regularMarketTime: cot("2027-02-08 15:59:00").getTime() / 1000, regularMarketPrice: 990 };
    expect(await ciclo(id, yahoo([], ayer))).toMatchObject({ negociosNuevos: 0 });
    expect(await filas(id)).toEqual([]);
  });

  it("con barras y meta, cada una va a su tabla", async () => {
    const id = await accion("Y3");
    const r = await ciclo(id, yahoo([cot("2027-02-09 09:30:00").getTime() / 1000], meta("11:47:23", 990)));
    expect(r).toMatchObject({ barrasNuevas: 1, negociosNuevos: 1 });
    expect(await db.precioIntradia.count({ where: { instrumentoId: id } })).toBe(1);
    expect(await filas(id)).toHaveLength(1);
  });
});
