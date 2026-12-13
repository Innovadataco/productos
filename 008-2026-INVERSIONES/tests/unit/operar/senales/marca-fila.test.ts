// E3' T3 · A6 · la marca de «fila leída de la tabla»: solo la fila que sale de `leerUmbralesSenales` pasa por `umbralDeFila`. Una fila literal, un spread, un `as`
// o una que vuelve de JSON lanza TypeError sin citar valores. Rojo primero. Datos FICTICIOS.
import { describe, expect, it } from "vitest";
import { umbralDeFila } from "@/operar/senales/construir";
import { esFilaDeUmbrales, leerUmbralesSenales, type UmbralesSenales } from "@/operar/senales/umbrales";
import { filaDelLector, lectorDoble, VALORES_V1_FICTICIOS } from "./apoyo/lector-umbrales.ficticio";

const CLAVES = ["dividendo", "comision", "puntas", "historia"] as const;
const LITERAL: UmbralesSenales = { ...VALORES_V1_FICTICIOS };

describe("A6 · la fila del lector", () => {
  it("pasa por umbralDeFila en las cuatro claves con umbral", async () => {
    const fila = await filaDelLector();
    for (const clave of CLAVES) expect(() => umbralDeFila(fila, clave), clave).not.toThrow();
    expect(umbralDeFila(fila, "dividendo").marca).toMatchObject({ clave: "dividendo", valor: "15", unidad: "dias" });
  });
  it("sale congelada y con la marca", async () => {
    const fila = await filaDelLector();
    expect(Object.isFrozen(fila)).toBe(true);
    expect(esFilaDeUmbrales(fila)).toBe(true);
  });
  it("sin ninguna fila, el lector devuelve null (no hay nada que marcar)", async () => {
    await expect(leerUmbralesSenales(lectorDoble(null))).resolves.toBeNull();
  });
});

describe("A6 · lo que no salió del lector lanza TypeError", () => {
  it("una fila literal", () => {
    for (const clave of CLAVES) expect(() => umbralDeFila(LITERAL, clave), clave).toThrow(TypeError);
    expect(esFilaDeUmbrales(LITERAL)).toBe(false);
  });
  it("un spread de la fila marcada", async () => {
    const copia = { ...(await filaDelLector()) };
    expect(() => umbralDeFila(copia, "dividendo")).toThrow(TypeError);
    expect(esFilaDeUmbrales(copia)).toBe(false);
  });
  it("la fila marcada con un campo cambiado por spread", async () => {
    const cambiada = { ...(await filaDelLector()), comisionPctAviso: 4 };
    expect(() => umbralDeFila(cambiada, "comision")).toThrow(TypeError);
  });
  it("un `as` sobre un objeto cualquiera", () => {
    const falsa = { id: "x", version: 9 } as unknown as UmbralesSenales;
    expect(() => umbralDeFila(falsa, "puntas")).toThrow(TypeError);
  });
  it("una fila que vuelve de JSON", async () => {
    const deJson = JSON.parse(JSON.stringify(await filaDelLector())) as UmbralesSenales;
    expect(() => umbralDeFila(deJson, "historia")).toThrow(TypeError);
  });
  it("null, un número y un texto", () => {
    for (const malo of [null, undefined, 1, "fila"]) {
      expect(() => umbralDeFila(malo as never, "dividendo")).toThrow(TypeError);
      expect(esFilaDeUmbrales(malo)).toBe(false);
    }
  });
  it("el mensaje no cita valores ni la fila", () => {
    try {
      umbralDeFila(LITERAL, "comision");
      expect.unreachable("tenía que lanzar");
    } catch (e) {
      const m = (e as Error).message;
      expect(m).not.toContain(LITERAL.id);
      expect(m).not.toMatch(/\d/);
    }
  });
});

describe("A6 · la marca no se exporta", () => {
  it("umbrales.ts solo exporta el chequeo: ningún WeakSet ni marcador", async () => {
    const modulo = await import("@/operar/senales/umbrales");
    const nombres = Object.keys(modulo);
    expect(nombres).toContain("esFilaDeUmbrales");
    for (const n of nombres) expect(modulo[n as keyof typeof modulo] instanceof WeakSet, n).toBe(false);
  });
});
