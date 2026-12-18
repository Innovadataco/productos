// D-039 E2' A1 · el lector de historia de las señales contra la base de PRUEBAS (spec §1c:130-136, E2-GATE1 D4). Rojo primero: el módulo aún no existe.
// Siembra con especies FICT (sin órdenes: «sin posición») y filas de todas las clases que el lector debe dejar fuera: un cierre retirado, uno posterior a hoy, uno vigente de OTRA fuente el mismo día que uno de Yahoo y cierres de otra especie. La serie grande tiene 300
// cierres: los 50 más viejos son salvajes, para que la σ cambie si se usaran (la ventana son los 250 MÁS NUEVOS: orderBy fecha DESC + take 250, y luego ascendente en memoria).
// La conexión de la prueba es la dueña de la tabla (como en hoja-leer.test.ts): el disparador de integridad la deja insertar otra fuente, un retirado, un futuro y VERIFICADO. (USD no se puede sembrar: CHECK precio_cierre_moneda_cop_chk.)
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { enSoloLectura } from "@/conciliacion/leer";
import { FUENTE } from "@/precios/guardar";
import { senalTendencia, type CierreDelDia } from "@/operar/senales/tendencia";
import { MINIMO_CIERRES_HISTORIA, VENTANA_DIAS_HISTORIA } from "@/operar/senales/minimo-cierres";
import { senalHistoria } from "@/operar/senales/historia";
import { filaDelLector } from "../../unit/operar/senales/apoyo/lector-umbrales.ficticio";
import { leerCierresDeSenales } from "@/operar/senales-servidor/leer-historia";
import { leerCierresDeLaVentana } from "@/operar/senales-servidor/leer-ventana-historia";
import { limpiarEspecies } from "../apoyo/limpiar-especies";

const db = new PrismaClient();
const corrida = Date.now().toString(36).toUpperCase().slice(-5);
const NEMO = { grande: `FICT${corrida}G`, b249: `FICT${corrida}B`, c250: `FICT${corrida}C`, ajena: `FICT${corrida}X`, v199: `FICT${corrida}D`, v200: `FICT${corrida}E`, b364: `FICT${corrida}F`, b365: `FICT${corrida}H` } as const;
const ids: Record<keyof typeof NEMO, string> = { grande: "", b249: "", c250: "", ajena: "", v199: "", v200: "", b364: "", b365: "" };
const HOY = new Date("2027-06-15T00:00:00.000Z"); // un martes
const DIA_MS = 86_400_000;
const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const esHabil = (d: Date) => d.getUTCDay() % 6 !== 0;

/** Los últimos `n` días hábiles hasta HOY (incluido), ascendentes. */
function diasHabiles(n: number): Date[] {
  const dias: Date[] = [];
  for (let d = HOY; dias.length < n; d = new Date(d.getTime() - DIA_MS)) if (esHabil(d)) dias.unshift(d);
  return dias;
}
/** Precio liso y creciente para las series de los bordes. */
const precioLiso = (j: number): number => Number((2000 + 0.5 * j + 3 * Math.sin(j)).toFixed(2));
/** La serie grande: los 50 más viejos (j < 50) saltan entre 100 y 9000; el resto es liso. */
const precioGrande = (j: number): number => (j < 50 ? (j % 2 === 0 ? 100 : 9000) : precioLiso(j));
const VERIFICADOS_GRANDE = new Set([10, 120, 240]); // el 10 queda FUERA de la ventana; el 120 y el 240, dentro

interface Fila { readonly dia: string; readonly precio: string; readonly estado: "VERIFICADO" | "NO_VERIFICADO" }
let serieGrande: Fila[] = []; // las 300 vigentes de Yahoo en COP, ascendentes

const leer = (instrumentoId: string) => enSoloLectura(db, (tx) => leerCierresDeSenales(tx, instrumentoId, HOY));
const pares = (cierres: readonly CierreDelDia[]) => cierres.map((c) => [c.dia, c.precio.toFixed()]);
const esperados = (filas: readonly Fila[]) => filas.map((f) => [f.dia, D(f.precio).toFixed()]);

beforeAll(async () => {
  const base = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!base.endsWith("_test")) throw new Error(`Se negó a correr sobre «${base}»`);
  for (const k of Object.keys(NEMO) as (keyof typeof NEMO)[]) {
    ids[k] = (await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: NEMO[k], nombre: `Especie ficticia ${k}` } })).id;
  }
  const base_ = { fuente: FUENTE, estado: "NO_VERIFICADO" as const, moneda: "COP" as const };
  const dias = diasHabiles(300);
  serieGrande = dias.map((d, j) => ({ dia: iso(d), precio: String(precioGrande(j)), estado: VERIFICADOS_GRANDE.has(j) ? "VERIFICADO" : "NO_VERIFICADO" }));
  await db.precioCierre.createMany({
    data: dias.map((d, j) => ({ ...base_, instrumentoId: ids.grande, fecha: d, precio: D(precioGrande(j)), estado: serieGrande[j]!.estado })),
  });
  // Lo que el lector debe dejar fuera, TODO dentro de las fechas de la ventana (si el filtro fallara, aparecería):
  await db.precioCierre.createMany({
    data: [
      // un cierre RETIRADO el día j=200 (la versión nueva es la vigente de arriba)
      { ...base_, instrumentoId: ids.grande, fecha: dias[200]!, precio: D(777), reemplazadoEn: new Date("2027-06-10T12:00:00Z") },
      // (un cierre en USD no se puede sembrar: la base lo rechaza con precio_cierre_moneda_cop_chk, migración 20261128140100; el filtro «COP» queda fijado por la prueba unitaria del contrato)
      // posterior a hoy
      { ...base_, instrumentoId: ids.grande, fecha: new Date(HOY.getTime() + DIA_MS), precio: D(4242) },
      // vigente de OTRA fuente, el mismo día que uno de Yahoo (hoy) y otro dentro de la ventana
      { ...base_, instrumentoId: ids.grande, fecha: HOY, precio: D(3131), fuente: "ficticia-otra" },
      { ...base_, instrumentoId: ids.grande, fecha: dias[100]!, precio: D(3232), fuente: "ficticia-otra" },
    ],
  });
  // Los bordes: 249 y 250 cierres exactos.
  await db.precioCierre.createMany({ data: diasHabiles(249).map((d, j) => ({ ...base_, instrumentoId: ids.b249, fecha: d, precio: D(precioLiso(j)) })) });
  await db.precioCierre.createMany({ data: diasHabiles(250).map((d, j) => ({ ...base_, instrumentoId: ids.c250, fecha: d, precio: D(precioLiso(j)) })) });
  // E3b (a) · los bordes de la ventana de la señal 5: 199 y 200 cierres dentro de (hoy−365, hoy], y el día 364 (entra) frente al 365 (no entra) con 199 más recientes.
  await db.precioCierre.createMany({ data: diasHabiles(199).map((d, j) => ({ ...base_, instrumentoId: ids.v199, fecha: d, precio: D(precioLiso(j)) })) });
  await db.precioCierre.createMany({ data: diasHabiles(200).map((d, j) => ({ ...base_, instrumentoId: ids.v200, fecha: d, precio: D(precioLiso(j)) })) });
  for (const [k, atras] of [["b364", 364], ["b365", 365]] as const) {
    await db.precioCierre.createMany({
      data: [...diasHabiles(199), new Date(HOY.getTime() - atras * DIA_MS)].map((d, j) => ({ ...base_, instrumentoId: ids[k], fecha: d, precio: D(precioLiso(j)) })),
    });
  }
  // Otra especie FICT: 5 cierres que no pueden entrar a ninguna lectura de las demás.
  await db.precioCierre.createMany({ data: diasHabiles(5).map((d, j) => ({ ...base_, instrumentoId: ids.ajena, fecha: d, precio: D(9000 + j) })) });
}, 120_000);

afterAll(async () => {
  await limpiarEspecies(db, { instrumentos: Object.values(ids).filter((i) => i !== ""), cargas: [] });
  await db.$disconnect();
}, 120_000);

describe("lector de historia · serie grande (300 cierres, ventana de 250)", () => {
  it("a) entran solo los de Yahoo, en COP, vigentes, hasta hoy y de esa especie: exactamente los 250 más nuevos de la serie sembrada", async () => {
    const r = await leer(ids.grande);
    expect(pares(r.cierres)).toEqual(esperados(serieGrande.slice(-250)));
    // lo que debía quedar fuera no está (por fecha y precio, que son únicos de cada intruso)
    const precios = r.cierres.map((c) => c.precio.toFixed());
    for (const intruso of ["777", "4242", "3131", "3232", "9000", "9001"]) expect(precios).not.toContain(intruso);
    expect(r.cierres.every((c) => c.dia <= iso(HOY))).toBe(true);
  });

  it("b) un cierre por día y en orden ascendente (dias estrictamente crecientes, AAAA-MM-DD)", async () => {
    const dias = (await leer(ids.grande)).cierres.map((c) => c.dia);
    expect(dias).toHaveLength(250);
    expect(new Set(dias).size).toBe(250);
    for (let i = 1; i < dias.length; i++) expect(dias[i]! > dias[i - 1]!).toBe(true);
    expect(dias.every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))).toBe(true);
    expect(dias.at(-1)).toBe(iso(HOY));
  });

  it("c) del día retirado entra solo la versión nueva (la vigente), no la retirada", async () => {
    const dia = serieGrande[200]!;
    const r = await leer(ids.grande);
    const delDia = r.cierres.filter((c) => c.dia === dia.dia);
    expect(delDia.map((c) => c.precio.toFixed())).toEqual([D(dia.precio).toFixed()]);
    expect(delDia[0]!.precio.toFixed()).not.toBe("777");
  });

  it("d) los NO_VERIFICADO de Yahoo entran sin reetiquetar y `noVerificados` los cuenta EXACTO sobre la ventana (248 de 250; no 297 de 300)", async () => {
    const r = await leer(ids.grande);
    const ventana = serieGrande.slice(-250);
    expect(ventana.filter((f) => f.estado === "VERIFICADO")).toHaveLength(2);
    expect(r.noVerificados).toBe(248);
    expect(r.noVerificados).not.toBe(serieGrande.filter((f) => f.estado === "NO_VERIFICADO").length);
    // los VERIFICADOS de la ventana también entran (no se filtra por estado)
    expect(r.cierres.map((c) => c.dia)).toEqual(expect.arrayContaining([serieGrande[120]!.dia, serieGrande[240]!.dia]));
    // el VERIFICADO de afuera (j = 10) no entra a la ventana
    expect(r.cierres.map((c) => c.dia)).not.toContain(serieGrande[10]!.dia);
  });

  it("D4 · la ventana son los 250 MÁS NUEVOS: la σ de la señal 6 sale de ellos y no de los 300 (los 50 viejos, salvajes, la cambiarían)", async () => {
    const r = await leer(ids.grande);
    const aCierres = (filas: readonly Fila[]): CierreDelDia[] => filas.map((f) => ({ dia: f.dia, precio: D(f.precio) }));
    const esperada = senalTendencia({ cierres: aCierres(serieGrande.slice(-250)) });
    const con300 = senalTendencia({ cierres: aCierres(serieGrande) });
    const masViejos250 = senalTendencia({ cierres: aCierres(serieGrande.slice(0, 250)) });
    const real = senalTendencia({ cierres: r.cierres });
    expect(esperada.estado).toBe("INFORMATIVA");
    expect(real).toEqual(esperada);
    // sensibilidad de la siembra: con otra ventana, la σ (300 cierres) o las medias (los 250 más viejos) saldrían distintas
    expect(real.valor!.volatilidadMensualPct).not.toBe(con300.valor!.volatilidadMensualPct);
    expect(real.valor!.media50).not.toBe(masViejos250.valor!.media50);
    expect(real.valor!.media200).not.toBe(masViejos250.valor!.media200);
    expect(real.valor!.volatilidadMensualPct).not.toBe(masViejos250.valor!.volatilidadMensualPct);
  });

  it("f) una compra con 0 acciones (especie sin órdenes ni lotes) y la historia completa da la señal 6 CON valor (§1c:134)", async () => {
    expect(await db.orden.count({ where: { instrumentoId: ids.grande } })).toBe(0);
    expect(await db.lote.count({ where: { instrumentoId: ids.grande } })).toBe(0);
    const s = senalTendencia({ cierres: (await leer(ids.grande)).cierres });
    expect(s).toMatchObject({ clave: "tendencia", estado: "INFORMATIVA", umbral: null, motivoSinDato: null });
    expect(s.valor).not.toBeNull();
  });

  it("g) CONTROL POSITIVO · una variante local SIN el filtro de fuente trae el día doble y `senalTendencia` lanza: el filtro es lo que garantiza una fila por día", async () => {
    const sinFiltro = await db.precioCierre.findMany({
      where: { instrumentoId: ids.grande, reemplazadoEn: null, moneda: "COP", fecha: { lte: HOY } },
      select: { fecha: true, precio: true },
      orderBy: { fecha: "asc" },
    });
    const dias = sinFiltro.map((f) => iso(f.fecha));
    expect(dias.length).toBeGreaterThan(new Set(dias).size); // hay días dobles (hoy y j=100)
    expect(() => senalTendencia({ cierres: sinFiltro.map((f) => ({ dia: iso(f.fecha), precio: f.precio })) })).toThrow(RangeError);
  });

  it("el lector no escribe: corre en una transacción de solo lectura y no deja filas nuevas", async () => {
    const antes = await db.precioCierre.count({ where: { instrumentoId: ids.grande } });
    await leer(ids.grande);
    expect(await db.precioCierre.count({ where: { instrumentoId: ids.grande } })).toBe(antes);
  });
});

describe("lector de historia · los bordes de 249 y 250 cierres (§1c:129)", () => {
  it("e) con 249 cierres: el lector devuelve 249 y la señal 6 sale SIN_DATO HISTORIA_INSUFICIENTE", async () => {
    const r = await leer(ids.b249);
    expect(r.cierres).toHaveLength(249);
    expect(r.noVerificados).toBe(249);
    expect(senalTendencia({ cierres: r.cierres })).toMatchObject({ estado: "SIN_DATO", valor: null, motivoSinDato: "HISTORIA_INSUFICIENTE" });
  });
  it("e) con 250 cierres: devuelve 250 y la señal 6 sale INFORMATIVA con valor", async () => {
    const r = await leer(ids.c250);
    expect(r.cierres).toHaveLength(250);
    expect(r.noVerificados).toBe(250);
    const s = senalTendencia({ cierres: r.cierres });
    expect(s.estado).toBe("INFORMATIVA");
    expect(s.valor).not.toBeNull();
  });
  it("una especie sin cierres: vacío y cero (la señal 6 saldrá SIN_DATO)", async () => {
    const sinCierres = await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: `FICT${corrida}Z`, nombre: "Especie ficticia sin cierres" } });
    try {
      expect(await leer(sinCierres.id)).toEqual({ cierres: [], noVerificados: 0 });
    } finally {
      await limpiarEspecies(db, { instrumentos: [sinCierres.id], cargas: [] });
    }
  });
  it("la otra especie FICT no se mezcla: solo sus 5 cierres", async () => {
    const r = await leer(ids.ajena);
    expect(r.cierres).toHaveLength(5);
    expect(r.cierres.every((c) => Number(c.precio.toFixed()) >= 9000)).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------
// E3b (a) · A4 · el lector PROPIO de la señal 5 (leerCierresDeLaVentana): la ventana (hoy−365, hoy], sin `take`. Mismas exclusiones que el de las señales 6 y 8 (otra fuente, retirado, posterior a hoy, otra especie), se tenga o no la especie.
// R4: la serie «grande» (300 hábiles) tiene MÁS de 250 cierres dentro de la ventana y sus 50 más viejos son salvajes: el lector de los 250 los recorta y el de la ventana no, así que el máximo y el conteo de la 5 salen distintos.
const RELOJ_5 = iso(HOY);
const DESDE_5 = new Date(HOY.getTime() - VENTANA_DIAS_HISTORIA * DIA_MS);
const leerVentana = (instrumentoId: string) => enSoloLectura(db, (tx) => leerCierresDeLaVentana(tx, instrumentoId, HOY));

describe("lector de la ventana de la señal 5 · serie grande (300 cierres, más de 250 dentro de la ventana)", () => {
  it("R4 · trae TODOS los cierres de la ventana, no los 250 más nuevos: el conteo y el máximo de la 5 cambian frente al lector de la 6", async () => {
    const dentro = serieGrande.filter((f) => new Date(`${f.dia}T00:00:00Z`) > DESDE_5);
    expect(dentro.length).toBeGreaterThan(250); // la siembra muerde: hay más de 250 en la ventana
    const r = await leerVentana(ids.grande);
    expect(pares(r)).toEqual(esperados(dentro));
    // el lector de los 250 recorta justo lo que la 5 necesita (los viejos salvajes de la ventana)
    const de250 = (await leer(ids.grande)).cierres;
    expect(de250).toHaveLength(250);
    expect(r.length).toBeGreaterThan(de250.length);
  });

  it("R4 · con la fila de umbrales, la 5 sobre la ventana completa ve el máximo salvaje (9000) y cuenta TODOS los cierres; sobre los 250 más nuevos no lo ve", async () => {
    const umbrales = await filaDelLector();
    const completa = senalHistoria({ cierres: await leerVentana(ids.grande), hoy: RELOJ_5, precio: D("2000"), umbrales });
    const recortada = senalHistoria({ cierres: (await leer(ids.grande)).cierres, hoy: RELOJ_5, precio: D("2000"), umbrales });
    const dentro = serieGrande.filter((f) => new Date(`${f.dia}T00:00:00Z`) > DESDE_5);
    expect(completa.valor?.cierresEnVentana).toBe(dentro.length);
    expect(completa.valor?.maximo52.precio).toBe("9000");
    expect(recortada.valor?.cierresEnVentana).toBe(250);
    expect(recortada.valor?.maximo52.precio).not.toBe("9000");
  });

  it("deja fuera lo mismo que el lector de los 250: un retirado, un posterior a hoy, otra fuente y otra especie; una fila por día en orden ascendente", async () => {
    const r = await leerVentana(ids.grande);
    const precios = r.map((c) => c.precio.toFixed());
    for (const intruso of ["777", "4242", "3131", "3232", "9001"]) expect(precios).not.toContain(intruso);
    expect(r.every((c) => c.dia <= iso(HOY))).toBe(true);
    const dias = r.map((c) => c.dia);
    expect(new Set(dias).size).toBe(dias.length);
    expect(dias).toEqual([...dias].sort());
    // del día retirado entra solo la versión nueva (la vigente)
    const retirado = serieGrande[200]!;
    expect(r.filter((c) => c.dia === retirado.dia).map((c) => c.precio.toFixed())).toEqual([D(retirado.precio).toFixed()]);
  });

  it("el lector no escribe: corre en solo lectura y no deja filas nuevas", async () => {
    const antes = await db.precioCierre.count({ where: { instrumentoId: ids.grande } });
    await leerVentana(ids.grande);
    expect(await db.precioCierre.count({ where: { instrumentoId: ids.grande } })).toBe(antes);
  });
});

describe("lector de la ventana de la señal 5 · los bordes: 199 y 200 cierres dentro de la ventana, el día 364 y el día 365", () => {
  const señalCon = async (id: string) => senalHistoria({ cierres: await leerVentana(id), hoy: RELOJ_5, precio: D("2000"), umbrales: await filaDelLector() });

  it("199 cierres: el lector trae 199 y la 5 sale SIN_DATO HISTORIA_INSUFICIENTE", async () => {
    expect(MINIMO_CIERRES_HISTORIA).toBe(200);
    expect(await leerVentana(ids.v199)).toHaveLength(199);
    expect(await señalCon(ids.v199)).toMatchObject({ estado: "SIN_DATO", motivoSinDato: "HISTORIA_INSUFICIENTE", valor: null });
  });
  it("200 cierres: el lector trae 200 y la 5 sale con valor, y cuenta 200 (la especie no tiene órdenes ni lotes: «se tenga o no»)", async () => {
    expect(await db.orden.count({ where: { instrumentoId: ids.v200 } })).toBe(0);
    expect(await db.lote.count({ where: { instrumentoId: ids.v200 } })).toBe(0);
    expect(await leerVentana(ids.v200)).toHaveLength(200);
    const s = await señalCon(ids.v200);
    expect(["AVISO", "SIN_AVISO"]).toContain(s.estado);
    expect(s.valor).toMatchObject({ cierresEnVentana: 200 });
  });
  it("el cierre de hace 364 días ENTRA (199 + 1 = 200: la 5 tiene valor) y el de hace 365 días NO entra (199: historia insuficiente)", async () => {
    const dentro = await leerVentana(ids.b364);
    expect(dentro).toHaveLength(200);
    expect(dentro[0]!.dia).toBe(iso(new Date(HOY.getTime() - 364 * DIA_MS)));
    expect(await señalCon(ids.b364)).toMatchObject({ valor: { cierresEnVentana: 200 } });
    const fuera = await leerVentana(ids.b365);
    expect(fuera).toHaveLength(199);
    expect(fuera.map((c) => c.dia)).not.toContain(iso(new Date(HOY.getTime() - 365 * DIA_MS)));
    expect(await señalCon(ids.b365)).toMatchObject({ estado: "SIN_DATO", motivoSinDato: "HISTORIA_INSUFICIENTE" });
  });
  it("las series de 249 y 250 cierres (bordes de la 6) quedan dentro de la ventana de la 5: la 5 tiene valor con las dos", async () => {
    for (const id of [ids.b249, ids.c250]) expect((await señalCon(id)).valor).not.toBeNull();
  });
  it("una especie sin cierres: vacío (la 5 saldrá SIN_DATO); la otra especie FICT no se mezcla (solo sus 5 cierres)", async () => {
    const sinCierres = await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: `FICT${corrida}Y`, nombre: "Especie ficticia sin cierres" } });
    try {
      expect(await leerVentana(sinCierres.id)).toEqual([]);
    } finally {
      await limpiarEspecies(db, { instrumentos: [sinCierres.id], cargas: [] });
    }
    expect(await leerVentana(ids.ajena)).toHaveLength(5);
  });
});
