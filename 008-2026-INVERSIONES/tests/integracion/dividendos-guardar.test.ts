// El camino único de escritura de dividendo_yahoo (src/dividendos/captura/guardar.ts) contra la base de PRUEBAS: el mismo evento dos veces escribe
// 0; un valor corregido escribe 1 fila nueva y la vieja no se toca; lo que Yahoo ya no publica no se borra (solo se cuenta). Especies `FICTICIA`,
// valores inventados y fechas de 2027 (como el dueño de la base, los disparadores de la inserción no aplican; lo que acotan lo prueba
// dividendos-tabla.test.ts).
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FUENTE_DIVIDENDOS, guardarDividendos } from "@/dividendos/captura/guardar";
import type { DividendoYahoo } from "@/dividendos/captura/yahoo-div";
import { limpiarEspecies } from "./apoyo/limpiar-especies";
import { MARGEN_RELOJ_BASE_MS } from "./apoyo/reloj-base";

const db = new PrismaClient();
const corrida = Date.now().toString(36).toUpperCase().slice(-5);
const cot = (texto: string): Date => new Date(`${texto.replace(" ", "T")}-05:00`);
const AHORA = cot("2027-06-30 12:00:00");
const ids: string[] = [];

async function accion(sufijo: string): Promise<string> {
  const id = (await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: `FICTICIAG${sufijo}${corrida}`, nombre: "Ficticia SA", activo: true } })).id;
  ids.push(id);
  return id;
}
const div = (texto: string, valor: string): DividendoYahoo => ({ instante: cot(texto), valor });
const filas = (instrumentoId: string) => db.dividendoYahoo.findMany({ where: { instrumentoId }, orderBy: [{ instante: "asc" }, { valor: "asc" }] });

beforeAll(async () => {
  const base = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!base.endsWith("_test")) throw new Error(`Se negó a correr sobre «${base}»`);
});

afterAll(async () => {
  await limpiarEspecies(db, { instrumentos: ids, cargas: [] });
  await db.$disconnect();
});

describe("guardarDividendos · sin duplicar", () => {
  it("guarda cada evento con la fuente yahoo:div, su hora exacta, su valor exacto y la hora de traída de la base", async () => {
    const id = await accion("A1");
    const r = await guardarDividendos(db, id, [div("2027-03-10 09:30:17", "123.456789"), div("2027-05-10 09:30:00", "50")], AHORA);
    expect(r).toEqual({ fueraDeVentana: 0, rechazados: 0, omitidosPorTope: 0, rechazadosPorTopeFilas: 0, vigentesDistintos: 0, truncada: false, nuevos: 2, corregidos: 0, yaNoPublicados: 0 });
    const [a, b, ...resto] = await filas(id);
    expect(resto).toEqual([]);
    expect(a).toMatchObject({ fuente: FUENTE_DIVIDENDOS });
    expect(FUENTE_DIVIDENDOS).toBe("yahoo:div");
    expect(a!.instante.toISOString()).toBe(cot("2027-03-10 09:30:17").toISOString());
    expect(a!.valor.toString()).toBe("123.456789");
    expect(b!.valor.toString()).toBe("50");
    expect(Math.abs(a!.traidoEn.getTime() - Date.now())).toBeLessThan(60_000);
  });

  it("el mismo evento dos veces escribe 0 (el primero se queda)", async () => {
    const id = await accion("A2");
    const evento = div("2027-03-10 09:30:00", "100");
    expect((await guardarDividendos(db, id, [evento], AHORA)).nuevos).toBe(1);
    const segunda = await guardarDividendos(db, id, [evento], AHORA);
    expect(segunda).toEqual({ fueraDeVentana: 0, rechazados: 0, omitidosPorTope: 0, rechazadosPorTopeFilas: 0, vigentesDistintos: 0, truncada: false, nuevos: 0, corregidos: 0, yaNoPublicados: 0 });
    const [f, ...resto] = await filas(id);
    expect(resto).toEqual([]);
    expect(f!.valor.toString()).toBe("100");
  });

  it("un valor corregido (mismo instante, otro valor) escribe 1 fila nueva y la vieja no se toca", async () => {
    const id = await accion("A3");
    await guardarDividendos(db, id, [div("2027-03-10 09:30:00", "100")], AHORA);
    const [vieja] = await filas(id);
    const r = await guardarDividendos(db, id, [div("2027-03-10 09:30:00", "120")], AHORA);
    expect(r).toEqual({ fueraDeVentana: 0, rechazados: 0, omitidosPorTope: 0, rechazadosPorTopeFilas: 0, vigentesDistintos: 0, truncada: false, nuevos: 1, corregidos: 1, yaNoPublicados: 0 });
    const todas = await filas(id);
    expect(todas.map((f) => f.valor.toString())).toEqual(["100", "120"]);
    expect(todas[0]).toEqual(vieja); // ni el valor ni la hora de traída de la vieja cambian
    // Margen por el reloj de la base (apoyo/reloj-base.ts): los dos traidoEn son clock_timestamp() de dos transacciones. El margen NO prueba que la corrección
    // sea posterior: el producto lo supone (M5: src/dividendos/captura/guardar.ts:106, vigenteDe toma el mayor traidoEn; src/dividendos/leer.ts:63 ordena por
    // instante desc, traidoEn desc). Si el reloj salta atrás entre las dos, la vieja quedaría como vigente: hallazgo del producto, no de la prueba.
    expect(todas[1]!.traidoEn.getTime()).toBeGreaterThanOrEqual(vieja!.traidoEn.getTime() - MARGEN_RELOJ_BASE_MS);
  });

  it("un evento nuevo entre los ya guardados: entra solo el nuevo", async () => {
    const id = await accion("A4");
    await guardarDividendos(db, id, [div("2027-03-10 09:30:00", "100")], AHORA);
    const r = await guardarDividendos(db, id, [div("2027-03-10 09:30:00", "100"), div("2027-05-10 09:30:00", "110")], AHORA);
    expect(r).toEqual({ fueraDeVentana: 0, rechazados: 0, omitidosPorTope: 0, rechazadosPorTopeFilas: 0, vigentesDistintos: 0, truncada: false, nuevos: 1, corregidos: 0, yaNoPublicados: 0 });
    expect(await filas(id)).toHaveLength(2);
  });

  it("el mismo evento de dos especies distintas entra para las dos", async () => {
    const a = await accion("A5");
    const b = await accion("A6");
    await guardarDividendos(db, a, [div("2027-03-10 09:30:00", "10")], AHORA);
    expect((await guardarDividendos(db, b, [div("2027-03-10 09:30:00", "10")], AHORA)).nuevos).toBe(1);
  });

  it("sin eventos no escribe nada ni toca la base", async () => {
    const id = await accion("A7");
    expect(await guardarDividendos(db, id, [], AHORA)).toEqual({ fueraDeVentana: 0, rechazados: 0, omitidosPorTope: 0, rechazadosPorTopeFilas: 0, vigentesDistintos: 0, truncada: false, nuevos: 0, corregidos: 0, yaNoPublicados: 0 });
    expect(await filas(id)).toEqual([]);
  });
});

describe("guardarDividendos · lo que Yahoo ya no publica no se borra", () => {
  it("lo guardado que ya no viene en la respuesta (dentro de los 5 años) se cuenta como ya no publicado y se queda", async () => {
    const id = await accion("N1");
    await guardarDividendos(db, id, [div("2027-03-10 09:30:00", "100"), div("2027-05-10 09:30:00", "110")], AHORA);
    const r = await guardarDividendos(db, id, [div("2027-05-10 09:30:00", "110")], AHORA);
    expect(r).toEqual({ fueraDeVentana: 0, rechazados: 0, omitidosPorTope: 0, rechazadosPorTopeFilas: 0, vigentesDistintos: 0, truncada: false, nuevos: 0, corregidos: 0, yaNoPublicados: 1 });
    expect(await filas(id)).toHaveLength(2);
  });

  it("lo que salió de la ventana de 5 años (Yahoo ya no lo pide) no cuenta como ya no publicado", async () => {
    const id = await accion("N2");
    await db.dividendoYahoo.createMany({ data: [{ instrumentoId: id, instante: cot("2021-01-04 09:30:00"), valor: 10, fuente: FUENTE_DIVIDENDOS }] });
    const r = await guardarDividendos(db, id, [div("2027-05-10 09:30:00", "110")], AHORA);
    expect(r).toEqual({ fueraDeVentana: 0, rechazados: 0, omitidosPorTope: 0, rechazadosPorTopeFilas: 0, vigentesDistintos: 0, truncada: false, nuevos: 1, corregidos: 0, yaNoPublicados: 0 });
  });

  it("un corregido no cuenta como ya no publicado (el instante sigue en la respuesta)", async () => {
    const id = await accion("N3");
    await guardarDividendos(db, id, [div("2027-03-10 09:30:00", "100")], AHORA);
    const r = await guardarDividendos(db, id, [div("2027-03-10 09:30:00", "120")], AHORA);
    expect(r.yaNoPublicados).toBe(0);
  });
});
