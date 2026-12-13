// DIV-USD · las dos migraciones del dólar (20261128140000_moneda_usd y 20261128140100_moneda_usd_solo_decretos) dejan escrito, en el
// propio archivo, cómo se REVIERTE: un enum de Postgres no puede perder un valor (ALTER TYPE … DROP VALUE no existe), así que
// volver a solo COP es un rodeo de varios pasos que nadie debe tener que inventar con la base en producción. Datos: solo texto.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const MIGRACIONES = path.join(__dirname, "..", "..", "..", "..", "prisma", "migrations");
const leer = (carpeta: string) => readFileSync(path.join(MIGRACIONES, carpeta, "migration.sql"), "utf8");
const PRIMERA = leer("20261128140000_moneda_usd");
const SEGUNDA = leer("20261128140100_moneda_usd_solo_decretos");

/** Solo los comentarios (`-- …`) de la migración. */
const comentarios = (sql: string): string => sql.split("\n").filter((l) => l.trimStart().startsWith("--")).join("\n");

describe("migraciones del dólar · la reversión queda documentada en cada una", () => {
  it.each([["la primera", PRIMERA], ["la segunda", SEGUNDA]])("%s trae los cinco pasos de la reversión, en orden", (_n, sql) => {
    const c = comentarios(sql);
    const pasos = [
      /REVERSI[ÓO]N/,
      /1\.[^\n]*(anular|borrar)[^\n]*decretos[^\n]*USD[^\n]*due[ñn]o/i,
      /2\.[^\n]*DROP[^\n]*6 CHECK/i,
      /3\.[^\n]*(recre|CREATE)[^\n]*Moneda[^\n]*solo (con )?COP[^\n]*ALTER COLUMN[^\n]*USING[^\n]*7 tablas[^\n]*DEFAULT/i,
      /4\.[^\n]*(borrar|DROP)[^\n]*tipo viejo/i,
      /5\.[^\n]*guardi[áa]n de esquema[^\n]*\['COP'\]/i,
    ];
    let desde = 0;
    for (const paso of pasos) {
      const m = paso.exec(c.slice(desde));
      expect(m, String(paso)).not.toBeNull();
      desde += m!.index + m![0].length;
    }
  });

  it("la advertencia: no aplicar la primera migración sin la segunda con la app activa (en las dos)", () => {
    for (const sql of [PRIMERA, SEGUNDA]) expect(comentarios(sql)).toMatch(/no aplicar la primera migraci[óo]n sin la segunda con la app activa/i);
  });

  it("los comentarios no cambian lo que hacen: la primera sigue siendo solo el ALTER TYPE y la segunda sigue con sus seis CHECK", () => {
    const sentencias = (sql: string) => sql.split("\n").filter((l) => l.trim() !== "" && !l.trimStart().startsWith("--")).join("\n");
    expect(sentencias(PRIMERA)).toBe(`ALTER TYPE "Moneda" ADD VALUE 'USD';`);
    expect(sentencias(SEGUNDA).match(/ADD CONSTRAINT/g)).toHaveLength(6);
  });
});
