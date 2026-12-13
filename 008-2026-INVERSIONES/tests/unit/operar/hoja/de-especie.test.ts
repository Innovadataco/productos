// HOJA-SEC B3 · la hoja lee UNA especie con funciones `…DeEspecie(tx, id: string)`, no con el `instrumentoId?` opcional: con el opcional, un id
// que llega como `undefined` por un descuido lee TODAS las especies en silencio. Las nuevas exigen un id (texto no vacío) ANTES de leer.
// Las viejas no cambian (el panel las usa sin id). La base es un doble que registra lo que se le pide. Datos inventados.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { pagosPendientesDeEspecieEnFoto, proximosDeEspecieEnFoto } from "@/datos-oficiales/decretos/leer";
import { leerDecisionesDeEspecie, leerReglasDeEspecie } from "@/plan/lectura";
import { leerEntradasDeEspecie } from "@/proyecciones/leer";

const HOY = new Date("2027-06-15T00:00:00.000Z");
const ID = "cm0000000000000000000id01";
const vacio = () => vi.fn().mockResolvedValue([]);
const fuente = (ruta: string) => readFileSync(new URL(`../../../../src/${ruta}`, import.meta.url), "utf8");
const MALOS = [["undefined", undefined], ["vacío", ""], ["null", null], ["un número", 7], ["un objeto", { in: ["a"] }]] as const;

describe("proximosDeEspecieEnFoto y pagosPendientesDeEspecieEnFoto", () => {
  it("piden solo los decretos de esa especie", async () => {
    const decretos = vacio();
    const tx = { dividendoDecretado: { findMany: decretos } } as never;
    await proximosDeEspecieEnFoto(tx, HOY, ID);
    await pagosPendientesDeEspecieEnFoto(tx, HOY, ID);
    expect(decretos).toHaveBeenCalledTimes(2);
    for (const [pedido] of decretos.mock.calls) expect((pedido as { where: { instrumentoId: string } }).where.instrumentoId).toBe(ID);
  });

  it.each(MALOS)("sin un id válido (%s) rechazan ANTES de leer: no caen a «todas las especies»", async (_nombre, id) => {
    const decretos = vacio();
    const tx = { dividendoDecretado: { findMany: decretos } } as never;
    await expect(proximosDeEspecieEnFoto(tx, HOY, id as never)).rejects.toBeInstanceOf(TypeError);
    await expect(pagosPendientesDeEspecieEnFoto(tx, HOY, id as never)).rejects.toBeInstanceOf(TypeError);
    expect(decretos).not.toHaveBeenCalled();
  });
});

describe("leerReglasDeEspecie", () => {
  it("pide solo las reglas de esa especie de esa versión", async () => {
    const reglas = vacio();
    expect(await leerReglasDeEspecie({ reglaPlan: { findMany: reglas } } as never, "version-1", ID)).toEqual([]);
    expect((reglas.mock.calls[0]![0] as { where: unknown }).where).toEqual({ planVersionId: "version-1", instrumentoId: ID });
  });

  it.each(MALOS)("sin un id válido (%s) rechaza antes de leer", async (_nombre, id) => {
    const reglas = vacio();
    await expect(leerReglasDeEspecie({ reglaPlan: { findMany: reglas } } as never, "version-1", id as never)).rejects.toBeInstanceOf(TypeError);
    expect(reglas).not.toHaveBeenCalled();
  });
});

describe("la hoja de vida las usa", () => {
  it("src/operar/hoja/leer.ts llama a las …DeEspecie y ya no a las del opcional", () => {
    const t = fuente("operar/hoja/leer.ts");
    // DIV-USD: las lecturas por especie reparten por moneda (pesos y, aparte, USD) con una sola lectura de decretos.
    expect(t).toMatch(/proximos(?:PorMoneda)?DeEspecieEnFoto\(/);
    expect(t).toMatch(/pagosPendientes(?:PorMoneda)?DeEspecieEnFoto\(/);
    expect(t).toMatch(/leerReglasDeEspecie\(/);
    expect(t).not.toMatch(/\bproximosEnFoto\(|\bpagosPendientesEnFoto\(|\bleerReglas\(/);
  });
});

// H10 · B-N2: `leerDecisionesDeEspecie` y `leerEntradasDeEspecie` también exigen el id (texto no vacío) ANTES de leer. Con `where: { instrumentoId: undefined }`
// Prisma no filtra y leería las decisiones (o los eventos) de TODAS las especies sin avisar.
describe("B-N2 · leerDecisionesDeEspecie y leerEntradasDeEspecie", () => {
  it("leerDecisionesDeEspecie pide solo las decisiones de esa especie", async () => {
    const decisiones = vacio();
    const db = { decision: { findMany: decisiones } } as never;
    await leerDecisionesDeEspecie(db, HOY, ID).catch(() => undefined);
    expect((decisiones.mock.calls[0]![0] as { where: unknown }).where).toEqual({ instrumentoId: ID });
  });

  it.each(MALOS)("leerDecisionesDeEspecie sin un id válido (%s) rechaza ANTES de leer", async (_nombre, id) => {
    const decisiones = vacio();
    await expect(leerDecisionesDeEspecie({ decision: { findMany: decisiones } } as never, HOY, id as never)).rejects.toBeInstanceOf(TypeError);
    expect(decisiones).not.toHaveBeenCalled();
  });

  it.each(MALOS)("leerEntradasDeEspecie sin un id válido (%s) rechaza ANTES de leer", async (_nombre, id) => {
    const eventos = vacio();
    const tx = { eventoCorporativo: { findMany: eventos } } as never;
    await expect(leerEntradasDeEspecie(tx, HOY, { instrumentoId: id as never, nemotecnico: "FICT", cantidad: 0n }, false)).rejects.toBeInstanceOf(TypeError);
    expect(eventos).not.toHaveBeenCalled();
  });

  it("leerEntradasDeEspecie sin la especie misma (undefined) rechaza, no cae a «todas»", async () => {
    await expect(leerEntradasDeEspecie({} as never, HOY, undefined as never, false)).rejects.toBeInstanceOf(TypeError);
  });
});
