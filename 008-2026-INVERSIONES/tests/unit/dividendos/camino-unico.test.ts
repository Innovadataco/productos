// Candado del camino ÚNICO de escritura de dividendo_yahoo: solo `src/dividendos/captura/guardar.ts` inserta (createMany con skipDuplicates, sin
// duplicar) y NADIE actualiza ni borra (el historial es permanente; la corrección es del dueño, por SQL y fuera de la app). Un segundo camino
// saltaría la deduplicación. Con control positivo: el detector muerde un caso plantado.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC = path.join(__dirname, "..", "..", "..", "src");
const ESCRITURA = /\bdividendoYahoo\s*\.\s*(create|createMany|update|updateMany|upsert|delete|deleteMany)\b/g;
const ESCRITURA_CRUDA = /\b(INSERT\s+INTO|UPDATE|DELETE\s+FROM|TRUNCATE(?:\s+TABLE)?)\s+"?dividendo_yahoo\b|=\s*\w+\.dividendoYahoo\s*;/i;

function archivos(dir: string): string[] {
  return readdirSync(dir).flatMap((nombre) => {
    const p = path.join(dir, nombre);
    return statSync(p).isDirectory() ? archivos(p) : /\.(ts|tsx)$/.test(nombre) ? [p] : [];
  });
}

function escrituras(): Record<string, string[]> {
  const usos: Record<string, Set<string>> = {};
  for (const archivo of archivos(SRC)) {
    for (const m of readFileSync(archivo, "utf8").matchAll(ESCRITURA)) (usos[m[1]!] ??= new Set()).add(path.relative(SRC, archivo));
  }
  return Object.fromEntries(Object.entries(usos).map(([op, set]) => [op, [...set].sort()]));
}

describe("dividendo_yahoo · un solo camino de escritura", () => {
  it("solo guardar.ts inserta (createMany); nada actualiza ni borra", () => {
    expect(escrituras()).toEqual({ createMany: [path.join("dividendos", "captura", "guardar.ts")] });
  });

  it("ningún módulo escribe con SQL crudo ni guarda el delegado en una variable", () => {
    expect(archivos(SRC).filter((a) => ESCRITURA_CRUDA.test(readFileSync(a, "utf8"))).map((a) => path.relative(SRC, a))).toEqual([]);
  });

  it("los scripts tampoco escriben (solo el servicio por guardar.ts)", () => {
    const scripts = path.join(SRC, "..", "scripts");
    const usos = archivos(scripts).filter((a) => ESCRITURA.test(readFileSync(a, "utf8")) || ESCRITURA_CRUDA.test(readFileSync(a, "utf8")));
    ESCRITURA.lastIndex = 0;
    expect(usos.map((a) => path.relative(scripts, a))).toEqual([]);
  });

  it("control positivo: los detectores muerden lo plantado", () => {
    for (const op of ["create", "createMany", "update", "updateMany", "upsert", "delete", "deleteMany"]) expect([...`db.dividendoYahoo.${op}({})`.matchAll(ESCRITURA)], op).toHaveLength(1);
    expect(ESCRITURA_CRUDA.test('INSERT INTO "dividendo_yahoo" VALUES (1)')).toBe(true);
    expect(ESCRITURA_CRUDA.test("UPDATE dividendo_yahoo SET valor = 1")).toBe(true);
    expect(ESCRITURA_CRUDA.test("DELETE FROM dividendo_yahoo")).toBe(true);
    expect(ESCRITURA_CRUDA.test("TRUNCATE dividendo_yahoo")).toBe(true);
    expect(ESCRITURA_CRUDA.test("const d = tx.dividendoYahoo;")).toBe(true);
  });

  it("la lectura sí es libre: findMany y SELECT no son escritura", () => {
    expect([..."db.dividendoYahoo.findMany({})".matchAll(ESCRITURA)]).toHaveLength(0);
    expect(ESCRITURA_CRUDA.test('SELECT * FROM "dividendo_yahoo"')).toBe(false);
  });

  it("la app (src/app) no importa el camino de escritura", () => {
    const app = archivos(path.join(SRC, "app")).filter((a) => /dividendos\/captura\/(guardar|ciclo)/.test(readFileSync(a, "utf8")));
    expect(app.map((a) => path.relative(SRC, a))).toEqual([]);
  });
});
