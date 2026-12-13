// Candado del camino ÚNICO de escritura de dividendo_decretado (fase C, C4a): solo src/datos-oficiales/decretos/guardar.ts
// crea (create) y retira (updateMany) decretos. La base no impone la cadena de versiones (condición de C1): un segundo
// camino podría dejar una v2 sin v1, un número que no sigue al anterior o un retiro sin sucesor. También: el tipo de
// fuente REGISTRO_DECRETOS solo aparece en
// src/datos-oficiales/decretos/ (ninguna otra carga crea filas crudas de decretos). Recorre src/ y scripts/.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = path.join(__dirname, "..", "..", "..", "..");
const CARPETAS = ["src", "scripts"].map((c) => path.join(RAIZ, c));
const ESCRITURA = /\bdividendoDecretado\s*\.\s*(create|createMany|createManyAndReturn|update|updateMany|updateManyAndReturn|upsert|delete|deleteMany)\b/g;
/** SQL crudo que escriba en dividendo_decretado, o un alias del delegado (`const d = tx.dividendoDecretado`): tampoco. */
const ESCRITURA_CRUDA = /\b(INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+"?dividendo_decretado\b|=\s*\w+\.dividendoDecretado\s*;|\{\s*dividendoDecretado\s*\}\s*=/i;
const TIPO_FUENTE = /\bREGISTRO_DECRETOS\b/;

function archivos(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    return statSync(p).isDirectory() ? archivos(p) : /\.(ts|tsx|mts|cts|js|mjs|cjs)$/.test(n) ? [p] : [];
  });
}

const todos = () => CARPETAS.flatMap(archivos);
const relativo = (a: string) => path.relative(RAIZ, a);

function escrituras(): Record<string, string[]> {
  const usos: Record<string, Set<string>> = {};
  for (const archivo of todos()) {
    for (const m of readFileSync(archivo, "utf8").matchAll(ESCRITURA)) (usos[m[1]!] ??= new Set()).add(relativo(archivo));
  }
  return Object.fromEntries(Object.entries(usos).map(([op, set]) => [op, [...set].sort()]));
}

describe("dividendo_decretado · un solo camino de escritura", () => {
  it("solo src/datos-oficiales/decretos/guardar.ts crea y retira; nada más escribe", () => {
    const guardar = path.join("src", "datos-oficiales", "decretos", "guardar.ts");
    expect(escrituras()).toEqual({ create: [guardar], updateMany: [guardar] });
  });

  it("ningún módulo ni script escribe con SQL crudo ni guarda el delegado en una variable", () => {
    expect(todos().filter((a) => ESCRITURA_CRUDA.test(readFileSync(a, "utf8"))).map(relativo)).toEqual([]);
  });

  it("REGISTRO_DECRETOS solo aparece en src/datos-oficiales/decretos/", () => {
    const fuera = todos().filter((a) => TIPO_FUENTE.test(readFileSync(a, "utf8"))).map(relativo).filter((a) => !a.startsWith(path.join("src", "datos-oficiales", "decretos") + path.sep));
    expect(fuera).toEqual([]);
  });

  it("control positivo: los detectores reconocen una escritura", () => {
    expect([..."tx.dividendoDecretado.createMany({".matchAll(ESCRITURA)].map((m) => m[1])).toEqual(["createMany"]);
    expect([..."db.dividendoDecretado . upsert(".matchAll(ESCRITURA)].map((m) => m[1])).toEqual(["upsert"]);
    expect(ESCRITURA_CRUDA.test('INSERT INTO "dividendo_decretado" ("id") VALUES')).toBe(true);
    expect(ESCRITURA_CRUDA.test('UPDATE dividendo_decretado SET "reemplazadoEn" = now()')).toBe(true);
    expect(ESCRITURA_CRUDA.test("const d = tx.dividendoDecretado;")).toBe(true);
    expect(ESCRITURA_CRUDA.test("const { dividendoDecretado } = tx;")).toBe(true);
    expect(ESCRITURA_CRUDA.test("db.dividendoDecretado.findMany({")).toBe(false);
    expect(TIPO_FUENTE.test('tipoFuente: "REGISTRO_DECRETOS"')).toBe(true);
  });
});

// D1: el formulario nuevo (registrar.ts, la ruta, la pantalla) NO escribe decretos por su cuenta. Control de mutación: si una
// escritura de guardar.ts se copia a otro archivo, el detector de arriba lo ve (y esta prueba se pondría roja si dejara de verlo).
describe("dividendo_decretado · control de mutación del camino único", () => {
  const usos = (fuentes: Readonly<Record<string, string>>): string[] =>
    Object.entries(fuentes).filter(([, t]) => [...t.matchAll(ESCRITURA)].length > 0).map(([ruta]) => ruta).sort();

  it("copiar las escrituras de guardar.ts a otro archivo lo hace aparecer; el camino real queda solo en guardar.ts", () => {
    const guardar = path.join("src", "datos-oficiales", "decretos", "guardar.ts");
    const texto = readFileSync(path.join(RAIZ, guardar), "utf8");
    expect(usos({ [guardar]: texto })).toEqual([guardar]);
    const copia = path.join("src", "app", "api", "decretos", "route.ts");
    expect(usos({ [guardar]: texto, [copia]: texto })).toEqual([copia, guardar].sort());
    expect(usos({ [copia]: "await tx.dividendoDecretado.updateMany({ where: {}, data: {} });" })).toEqual([copia]);
  });

  it("los módulos del formulario no escriben decretos: solo llaman a guardarDecretos", () => {
    const formulario = ["registrar.ts", "formulario.ts", "historial.ts", "historial-estado.ts"].map((n) => path.join(RAIZ, "src", "datos-oficiales", "decretos", n));
    for (const ruta of formulario.filter((r) => existsSync(r))) expect(readFileSync(ruta, "utf8").match(ESCRITURA), relativo(ruta)).toBeNull();
  });
});
