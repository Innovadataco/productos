// Forma de las migraciones de la comisión de dividendo de Trii (INV-SPEC-28, F1). Lo que muerde en la base lo prueba
// tests/integracion/ajuste-caja-comision-dividendo.test.ts; aquí, el orden que hace segura la migración en producción:
// - los valores nuevos de los enums van solos, en su propia migración (un valor no se usa en la transacción en que nace);
// - el CHECK nuevo de ajuste_caja (que ya tiene filas) nace NOT VALID y se valida en la misma migración;
// - el schema de Prisma y el guardián de producción conocen los valores y el CHECK nuevos.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = path.join(__dirname, "..", "..", "..", "..");
const MIGRACIONES = path.join(RAIZ, "prisma", "migrations");
const TIPOS = "20261227230000_comision_dividendo_tipos";
const CHECK = "20261227230100_comision_dividendo_check";
const leer = (carpeta: string) => readFileSync(path.join(MIGRACIONES, carpeta, "migration.sql"), "utf8");
const sinComentarios = (sql: string) => sql.replace(/--.*$/gm, "");
const sentencias = (sql: string) => sinComentarios(sql).split(";").map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean);
const bloque = (texto: string, nombre: string) => new RegExp(`enum ${nombre} \\{([\\s\\S]*?)\\n\\}`).exec(texto)?.[1] ?? "";

describe("migración de los tipos de la comisión de dividendo", () => {
  it("solo agrega COMISION_DIVIDENDO_TRII a CategoriaAjusteCaja y REGISTRO_COMISION_DIVIDENDOS a TipoFuente", () => {
    expect(sentencias(leer(TIPOS))).toEqual([
      `ALTER TYPE "CategoriaAjusteCaja" ADD VALUE 'COMISION_DIVIDENDO_TRII'`,
      `ALTER TYPE "TipoFuente" ADD VALUE 'REGISTRO_COMISION_DIVIDENDOS'`,
    ]);
  });

  it("es posterior a la última migración que ya existía (20261222030000)", () => {
    expect(TIPOS > "20261222030000_movimientos_esperados").toBe(true);
    expect(CHECK > TIPOS).toBe(true);
  });
});

describe("migración del CHECK de la comisión de dividendo", () => {
  const sql = leer(CHECK);
  const codigo = sinComentarios(sql);
  const lista = sentencias(sql);

  it("el CHECK exige la referencia dividendo:<id> y un monto sin NaN, y nace NOT VALID", () => {
    const i = lista.findIndex((s) => s.startsWith(`ALTER TABLE "ajuste_caja" ADD CONSTRAINT "ajuste_caja_comision_dividendo_chk"`));
    expect(i).toBeGreaterThanOrEqual(0);
    expect(lista[i]).toBe(
      `ALTER TABLE "ajuste_caja" ADD CONSTRAINT "ajuste_caja_comision_dividendo_chk" CHECK ("categoria" <> 'COMISION_DIVIDENDO_TRII' OR ("referenciaEvidencia" IS NOT NULL AND "referenciaEvidencia" ~ '^dividendo:[a-z0-9]+$' AND "monto" <> 'NaN')) NOT VALID`,
    );
    expect(lista[i + 1]).toBe(`ALTER TABLE "ajuste_caja" VALIDATE CONSTRAINT "ajuste_caja_comision_dividendo_chk"`);
  });

  it("no fija el signo del monto (una corrección sobre un estimado puede ser positiva) y lo explica", () => {
    expect(codigo).not.toMatch(/"monto"\s*[<>]\s*0/);
    expect(sql).toMatch(/signo/i);
  });

  it("es aditiva y no usa los valores nuevos del enum por fuera del CHECK (van en la migración anterior)", () => {
    expect(codigo).not.toMatch(/\bDROP\b|\bRENAME\b|\bTRUNCATE\b|ALTER\s+COLUMN|\bDELETE\b\s+FROM|\bUPDATE\s+"/i);
    expect(codigo).not.toMatch(/ADD\s+VALUE/i);
    expect(lista).toHaveLength(3); // SET LOCAL lock_timeout + ADD CONSTRAINT + VALIDATE
  });
});

describe("schema.prisma y guardián de producción", () => {
  const schema = readFileSync(path.join(RAIZ, "prisma", "schema.prisma"), "utf8");
  const guardian = readFileSync(path.join(RAIZ, "scripts", "verificar-esquema.sql"), "utf8");

  it("CategoriaAjusteCaja y TipoFuente tienen los valores nuevos", () => {
    expect(bloque(schema, "CategoriaAjusteCaja")).toMatch(/^\s+COMISION_DIVIDENDO_TRII\b/m);
    expect(bloque(schema, "TipoFuente")).toMatch(/^\s+REGISTRO_COMISION_DIVIDENDOS\b/m);
  });

  it("el guardián exige el CHECK nuevo con la definición que escribe PostgreSQL", () => {
    expect(guardian).toContain(
      `['ajuste_caja', 'ajuste_caja_comision_dividendo_chk', 'CHECK (((categoria <> ''COMISION_DIVIDENDO_TRII''::"CategoriaAjusteCaja") OR (("referenciaEvidencia" IS NOT NULL) AND ("referenciaEvidencia" ~ ''^dividendo:[a-z0-9]+$''::text) AND (monto <> ''NaN''::numeric))))'],`,
    );
  });
});
