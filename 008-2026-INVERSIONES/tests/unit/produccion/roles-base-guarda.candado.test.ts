// Candado: roles-base.test.ts llama a guardaPgReal( ANTES del primer DROP DATABASE (y de cualquier otro paso que
// toque el clúster). Si alguien mueve o quita la llamada, la vía INV_ROLES_PG_REAL=1 dejaría de fallar cerrado.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ruta008 } from "./falsos";

const fuente = readFileSync(ruta008("tests/unit/produccion/roles-base.test.ts"), "utf8");

describe("candado · roles-base llama a guardaPgReal antes de tocar el clúster", () => {
  it("guardaPgReal( aparece, y antes del primer DROP DATABASE", () => {
    const llamada = fuente.indexOf("guardaPgReal(");
    const primerDrop = fuente.indexOf("DROP DATABASE");
    expect(llamada).toBeGreaterThanOrEqual(0);
    expect(primerDrop).toBeGreaterThanOrEqual(0);
    expect(llamada).toBeLessThan(primerDrop);
  });
  it("guardaPgReal( aparece antes de CREATE DATABASE y de crear-roles-prod", () => {
    const llamada = fuente.indexOf("guardaPgReal(");
    expect(llamada).toBeGreaterThanOrEqual(0);
    expect(llamada).toBeLessThan(fuente.indexOf("CREATE DATABASE"));
    expect(llamada).toBeLessThan(fuente.indexOf('ruta008("scripts/crear-roles-prod.sql")'));
  });
});

describe("candado · el afterAll de roles-base solo limpia lo que creó (bandera creado)", () => {
  const inicio = fuente.indexOf("afterAll(async () => {");
  const fin = fuente.indexOf("}, 60_000);", inicio);
  const cuerpoAfterAll = inicio >= 0 && fin > inicio ? fuente.slice(inicio, fin) : "";

  it("el afterAll exige la bandera creado y no depende de que exista admin", () => {
    expect(cuerpoAfterAll).not.toBe("");
    expect(cuerpoAfterAll).toContain("if (creado)");
    expect(cuerpoAfterAll).not.toContain("if (admin)");
  });
  it("creado = true se pone después de la comprobación «ya existen» y antes de borrar o crear nada", () => {
    const comprobacion = fuente.indexOf("ya existen en este clúster");
    const bandera = fuente.indexOf("creado = true");
    expect(comprobacion).toBeGreaterThanOrEqual(0);
    expect(bandera).toBeGreaterThan(comprobacion);
    expect(bandera).toBeLessThan(fuente.indexOf("DROP DATABASE"));
    expect(bandera).toBeLessThan(fuente.indexOf("CREATE DATABASE"));
  });
});
