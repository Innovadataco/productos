// D-038 R4 · el precio USADO de la simulación guardada contra la base de PRUEBAS. Cada caso siembra su especie `FICTICIA` (barras,
// correcciones y negocios de 2027, como el dueño de la base: lo de la app va por el camino único de precios/intradia/guardar.ts) y
// afirma que la fuente, el origen y las horas salen de la BASE y no del puntero. Nada pide Yahoo a la red.
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leerBarraYahoo, leerVigentesDelDia } from "@/precios/intradia/vigente";
import { resolverPrecioUsado } from "@/operar/guardadas/precio-usado";
import { limpiarEspecies } from "../apoyo/limpiar-especies";

const db = new PrismaClient();
const corrida = Date.now().toString(36).toUpperCase().slice(-5);
const cot = (texto: string): Date => new Date(`${texto.replace(" ", "T")}-05:00`);
const D = (v: string) => new Prisma.Decimal(v);
const ids: string[] = [];

async function accion(sufijo: string): Promise<string> {
  const id = (await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: `FICTICIAU${sufijo}${corrida}`, nombre: "Ficticia SA", activo: true } })).id;
  ids.push(id);
  return id;
}
const barra = (instrumentoId: string, instante: Date, precio: string) =>
  db.precioIntradia.create({ data: { instrumentoId, instante, precio: D(precio), fuente: "yahoo", conRetraso: true } });
const correccion = (b: { id: string; instante: Date }, secuencia: number, anterior: string, precio: string) =>
  db.correccionPrecioIntradia.create({ data: { precioIntradiaId: b.id, instante: b.instante, secuencia, precioAnterior: D(anterior), precio: D(precio), fuente: "yahoo" } });
const negocio = (instrumentoId: string, instante: Date, precio: string) =>
  db.precioNegocio.create({ data: { instrumentoId, instante, precio: D(precio), fuente: "yahoo:negocio" } });
const iso = (d: Date) => d.toISOString();
const CIERRE = { precio: D("1234.5"), fecha: new Date("2027-02-08T00:00:00.000Z"), traidoEn: new Date("2027-02-08T23:00:00.000Z") };

beforeAll(async () => {
  const base = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!base.endsWith("_test")) throw new Error(`Se negó a correr sobre «${base}»`);
});
afterAll(async () => {
  await limpiarEspecies(db, { instrumentos: ids, cargas: [] });
  await db.$disconnect();
});

describe("resolverPrecioUsado · con puntero de Yahoo", () => {
  it("una barra que coincide: YAHOO con origen BARRA y las horas de la base", async () => {
    const id = await accion("A1");
    const b = await barra(id, cot("2027-02-09 11:00:00"), "1000");
    const r = await resolverPrecioUsado(db, { instrumentoId: id, precioActual: "1000", instanteYahoo: iso(b.instante), cierre: CIERRE });
    expect(r).toEqual({ fuente: "YAHOO", precio: "1000", instanteBarra: iso(b.instante), fechaCierre: null, traidoEn: iso(b.traidoEn), origenYahoo: "BARRA", avisoYahoo: null });
  });

  it("el precio redondeado como el campo (2 decimales) coincide: la barra de 1000,004 es 1000", async () => {
    const id = await accion("A2");
    const b = await barra(id, cot("2027-02-09 11:01:00"), "1000.004");
    const r = await resolverPrecioUsado(db, { instrumentoId: id, precioActual: "1000", instanteYahoo: iso(b.instante), cierre: null });
    expect(r).toMatchObject({ fuente: "YAHOO", origenYahoo: "BARRA" });
  });

  it("una barra corregida: coincide con el precio vigente (la corrección) y con el original; uno ajeno no", async () => {
    const id = await accion("B1");
    const b = await barra(id, cot("2027-02-09 11:02:00"), "1000");
    await correccion(b, 1, "1000", "990");
    const dado = (precioActual: string) => resolverPrecioUsado(db, { instrumentoId: id, precioActual, instanteYahoo: iso(b.instante), cierre: null });
    expect(await dado("990")).toMatchObject({ fuente: "YAHOO", origenYahoo: "BARRA", traidoEn: iso(b.traidoEn) });
    expect(await dado("1000")).toMatchObject({ fuente: "YAHOO", origenYahoo: "BARRA" });
    expect(await dado("985")).toMatchObject({ fuente: "ESCRITO_TRII", avisoYahoo: "YAHOO_NO_COINCIDE", origenYahoo: null, instanteBarra: null, traidoEn: null });
  });

  it("una barra de OTRO día sigue siendo YAHOO: la foto que trajo la página aunque sea vieja", async () => {
    const id = await accion("C1");
    const b = await barra(id, cot("2027-01-15 14:30:00"), "2345.5");
    const r = await resolverPrecioUsado(db, { instrumentoId: id, precioActual: "2345.5", instanteYahoo: iso(b.instante), cierre: CIERRE });
    expect(r).toMatchObject({ fuente: "YAHOO", origenYahoo: "BARRA", instanteBarra: iso(b.instante) });
  });

  it("un negocio que coincide: YAHOO con origen NEGOCIO y su traidoEn", async () => {
    const id = await accion("N1");
    const n = await negocio(id, cot("2027-02-09 11:05:00"), "500");
    const r = await resolverPrecioUsado(db, { instrumentoId: id, precioActual: "500", instanteYahoo: iso(n.instante), cierre: null });
    expect(r).toEqual({ fuente: "YAHOO", precio: "500", instanteBarra: iso(n.instante), fechaCierre: null, traidoEn: iso(n.traidoEn), origenYahoo: "NEGOCIO", avisoYahoo: null });
  });

  it("un negocio con segundos se encuentra por su minuto", async () => {
    const id = await accion("N2");
    const n = await negocio(id, cot("2027-02-09 11:06:42"), "510");
    const r = await resolverPrecioUsado(db, { instrumentoId: id, precioActual: "510", instanteYahoo: iso(cot("2027-02-09 11:06:00")), cierre: null });
    expect(r).toMatchObject({ fuente: "YAHOO", origenYahoo: "NEGOCIO", instanteBarra: iso(n.instante) });
  });

  it("uno que no coincide: ESCRITO_TRII con YAHOO_NO_COINCIDE y el precio escrito", async () => {
    const id = await accion("M1");
    const b = await barra(id, cot("2027-02-09 11:07:00"), "1000");
    const r = await resolverPrecioUsado(db, { instrumentoId: id, precioActual: "1001", instanteYahoo: iso(b.instante), cierre: null });
    expect(r).toEqual({ fuente: "ESCRITO_TRII", precio: "1001", instanteBarra: null, fechaCierre: null, traidoEn: null, origenYahoo: null, avisoYahoo: "YAHOO_NO_COINCIDE" });
  });

  it("uno que no existe: ESCRITO_TRII con YAHOO_NO_ENCONTRADO, sin lanzar", async () => {
    const id = await accion("X1");
    const r = await resolverPrecioUsado(db, { instrumentoId: id, precioActual: "1000", instanteYahoo: "2027-02-09T16:00:00.000Z", cierre: null });
    expect(r).toEqual({ fuente: "ESCRITO_TRII", precio: "1000", instanteBarra: null, fechaCierre: null, traidoEn: null, origenYahoo: null, avisoYahoo: "YAHOO_NO_ENCONTRADO" });
  });

  it("un puntero que no es una fecha o no es de un minuto exacto no lanza: YAHOO_NO_ENCONTRADO", async () => {
    const id = await accion("X2");
    await barra(id, cot("2027-02-09 11:08:00"), "1000");
    for (const malo of ["basura", "", "2027-02-09T16:08:30.000Z"]) {
      const r = await resolverPrecioUsado(db, { instrumentoId: id, precioActual: "1000", instanteYahoo: malo, cierre: null });
      expect(r).toMatchObject({ fuente: "ESCRITO_TRII", avisoYahoo: "YAHOO_NO_ENCONTRADO" });
    }
  });

  it("la barra de OTRA especie con ese instante no cuenta", async () => {
    const a = await accion("O1");
    const otra = await accion("O2");
    const b = await barra(otra, cot("2027-02-09 11:09:00"), "1000");
    const r = await resolverPrecioUsado(db, { instrumentoId: a, precioActual: "1000", instanteYahoo: iso(b.instante), cierre: null });
    expect(r).toMatchObject({ fuente: "ESCRITO_TRII", avisoYahoo: "YAHOO_NO_ENCONTRADO" });
  });
});

describe("resolverPrecioUsado · sin puntero", () => {
  it("con precio y sin puntero: ESCRITO_TRII sin aviso", async () => {
    const id = await accion("S1");
    const r = await resolverPrecioUsado(db, { instrumentoId: id, precioActual: "1500.25", instanteYahoo: null, cierre: CIERRE });
    expect(r).toEqual({ fuente: "ESCRITO_TRII", precio: "1500.25", instanteBarra: null, fechaCierre: null, traidoEn: null, origenYahoo: null, avisoYahoo: null });
  });

  it("vacío con cierre: ULTIMO_CIERRE con el precio, la fecha y el traidoEn del cierre ya leído", async () => {
    const id = await accion("V1");
    const r = await resolverPrecioUsado(db, { instrumentoId: id, precioActual: null, instanteYahoo: null, cierre: CIERRE });
    expect(r).toEqual({ fuente: "ULTIMO_CIERRE", precio: "1234.5", instanteBarra: null, fechaCierre: "2027-02-08", traidoEn: "2027-02-08T23:00:00.000Z", origenYahoo: null, avisoYahoo: null });
  });

  it("vacío sin cierre: SIN_CIERRE y sin precio", async () => {
    const id = await accion("V2");
    const r = await resolverPrecioUsado(db, { instrumentoId: id, precioActual: null, instanteYahoo: null, cierre: null });
    expect(r).toEqual({ fuente: "SIN_CIERRE", precio: null, instanteBarra: null, fechaCierre: null, traidoEn: null, origenYahoo: null, avisoYahoo: null });
  });

  it("vacío con un puntero que llegó de más: manda el vacío (el cierre), el puntero no se mira", async () => {
    const id = await accion("V3");
    const b = await barra(id, cot("2027-02-09 11:10:00"), "1000");
    const r = await resolverPrecioUsado(db, { instrumentoId: id, precioActual: null, instanteYahoo: iso(b.instante), cierre: CIERRE });
    expect(r).toMatchObject({ fuente: "ULTIMO_CIERRE", avisoYahoo: null });
  });
});

describe("leerBarraYahoo", () => {
  it("devuelve el vigente, el original, la secuencia y las horas de la base", async () => {
    const id = await accion("L1");
    const b = await barra(id, cot("2027-02-09 12:00:00"), "1000");
    await correccion(b, 1, "1000", "990");
    await correccion(b, 2, "990", "985");
    const r = await leerBarraYahoo(db, id, b.instante);
    expect(r).toMatchObject({ origenYahoo: "BARRA", secuencia: 2, conRetraso: true });
    expect(r?.precioVigente.toString()).toBe("985");
    expect(r?.precioOriginal.toString()).toBe("1000");
    expect(r?.instante.toISOString()).toBe(iso(b.instante));
    expect(r?.traidoEn.toISOString()).toBe(iso(b.traidoEn));
  });

  it("un negocio sale con origen NEGOCIO, secuencia 0 y conRetraso verdadero (todo lo de Yahoo trae retraso)", async () => {
    const id = await accion("L2");
    const n = await negocio(id, cot("2027-02-09 12:01:00"), "77.5");
    const r = await leerBarraYahoo(db, id, n.instante);
    expect(r).toMatchObject({ origenYahoo: "NEGOCIO", secuencia: 0, conRetraso: true });
    expect(r?.precioVigente.toString()).toBe("77.5");
    expect(r?.precioOriginal.toString()).toBe("77.5");
  });

  it("si hay barra y negocio en el mismo minuto, gana la barra", async () => {
    const id = await accion("L3");
    const b = await barra(id, cot("2027-02-09 12:02:00"), "100");
    await negocio(id, cot("2027-02-09 12:02:30"), "101");
    expect((await leerBarraYahoo(db, id, b.instante))?.origenYahoo).toBe("BARRA");
  });

  it("sin barra ni negocio devuelve null", async () => {
    const id = await accion("L4");
    expect(await leerBarraYahoo(db, id, cot("2027-02-09 12:03:00"))).toBeNull();
  });
});

describe("leerVigentesDelDia y precio_negocio (la pregunta abierta de la spec)", () => {
  it("NO incluye el negocio: con solo un negocio del día devuelve vacío; el campo se prellena solo con barras", async () => {
    const id = await accion("Q1");
    await negocio(id, cot("2027-02-09 12:10:00"), "50");
    expect(await leerVigentesDelDia(db, id, new Date("2027-02-09T00:00:00.000Z"))).toEqual([]);
    await barra(id, cot("2027-02-09 12:11:00"), "51");
    expect((await leerVigentesDelDia(db, id, new Date("2027-02-09T00:00:00.000Z"))).map((x) => x.precio.toString())).toEqual(["51"]);
  });
});
