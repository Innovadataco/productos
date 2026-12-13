// Candado del camino ÚNICO de escritura de precio_intradia, de precio_negocio (el último negocio de la meta de Yahoo) y de correccion_precio_intradia
// (las correcciones registradas del pedido final): solo
// `src/precios/intradia/guardar.ts` inserta (sin duplicar, con ON CONFLICT DO NOTHING) y solo `src/precios/intradia/depurar.ts`
// borra (la retención). Nada actualiza. Un segundo camino saltaría los topes y la deduplicación. Con control positivo: el
// detector muerde un caso plantado.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC = path.join(__dirname, "..", "..", "..", "src");
const ESCRITURA = /\b(precioIntradia|precioNegocio|correccionPrecioIntradia)\s*\.\s*(create|createMany|update|updateMany|upsert|delete|deleteMany)\b/g;
const ESCRITURA_CRUDA = /\b(INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+"?(precio_(intradia|negocio)|correccion_precio_intradia)\b|=\s*\w+\.(precioIntradia|precioNegocio|correccionPrecioIntradia)\s*;/i;

function archivos(dir: string): string[] {
  return readdirSync(dir).flatMap((nombre) => {
    const p = path.join(dir, nombre);
    return statSync(p).isDirectory() ? archivos(p) : /\.(ts|tsx)$/.test(nombre) ? [p] : [];
  });
}

/** Por tabla (precioIntradia, precioNegocio, correccionPrecioIntradia) y operación, los archivos de src que escriben. */
function escrituras(): Record<string, Record<string, string[]>> {
  const usos: Record<string, Record<string, Set<string>>> = {};
  for (const archivo of archivos(SRC)) {
    for (const m of readFileSync(archivo, "utf8").matchAll(ESCRITURA)) ((usos[m[1]!] ??= {})[m[2]!] ??= new Set()).add(path.relative(SRC, archivo));
  }
  return Object.fromEntries(Object.entries(usos).map(([tabla, ops]) => [tabla, Object.fromEntries(Object.entries(ops).map(([op, set]) => [op, [...set].sort()]))]));
}

describe("precio_intradia y precio_negocio · un solo camino de escritura", () => {
  it("solo guardar.ts inserta (createMany) y solo depurar.ts borra (deleteMany), en las tres tablas; nada actualiza", () => {
    const guardar = path.join("precios", "intradia", "guardar.ts");
    const depurar = path.join("precios", "intradia", "depurar.ts");
    expect(escrituras()).toEqual({
      precioIntradia: { createMany: [guardar], deleteMany: [depurar] },
      precioNegocio: { createMany: [guardar], deleteMany: [depurar] },
      correccionPrecioIntradia: { createMany: [guardar], deleteMany: [depurar] },
    });
  });

  it("ningún módulo escribe con SQL crudo ni guarda el delegado en una variable", () => {
    expect(archivos(SRC).filter((a) => ESCRITURA_CRUDA.test(readFileSync(a, "utf8"))).map((a) => path.relative(SRC, a))).toEqual([]);
  });

  it("control positivo: los detectores muerden lo plantado, también en precio_negocio", () => {
    expect([..."db.precioIntradia.create({})".matchAll(ESCRITURA)]).toHaveLength(1);
    expect([..."tx.precioIntradia.updateMany({})".matchAll(ESCRITURA)]).toHaveLength(1);
    expect([..."db.precioNegocio.create({})".matchAll(ESCRITURA)]).toHaveLength(1);
    expect([..."tx.precioNegocio.upsert({})".matchAll(ESCRITURA)]).toHaveLength(1);
    expect(ESCRITURA_CRUDA.test('INSERT INTO "precio_intradia" VALUES (1)')).toBe(true);
    expect(ESCRITURA_CRUDA.test("DELETE FROM precio_intradia")).toBe(true);
    expect(ESCRITURA_CRUDA.test("const p = tx.precioIntradia;")).toBe(true);
    expect(ESCRITURA_CRUDA.test('INSERT INTO "precio_negocio" VALUES (1)')).toBe(true);
    expect(ESCRITURA_CRUDA.test("UPDATE precio_negocio SET precio = 1")).toBe(true);
    expect(ESCRITURA_CRUDA.test("const p = tx.precioNegocio;")).toBe(true);
    expect([..."db.correccionPrecioIntradia.create({})".matchAll(ESCRITURA)]).toHaveLength(1);
    expect([..."tx.correccionPrecioIntradia.updateMany({})".matchAll(ESCRITURA)]).toHaveLength(1);
    expect(ESCRITURA_CRUDA.test('INSERT INTO "correccion_precio_intradia" VALUES (1)')).toBe(true);
    expect(ESCRITURA_CRUDA.test("DELETE FROM correccion_precio_intradia")).toBe(true);
    expect(ESCRITURA_CRUDA.test("const c = tx.correccionPrecioIntradia;")).toBe(true);
  });

  it("la lectura sí es libre: findMany y SELECT no son escritura", () => {
    expect([..."db.precioNegocio.findMany({})".matchAll(ESCRITURA)]).toHaveLength(0);
    expect(ESCRITURA_CRUDA.test('SELECT * FROM "precio_negocio"')).toBe(false);
    expect(ESCRITURA_CRUDA.test('SELECT c.precio FROM "correccion_precio_intradia" c')).toBe(false);
  });

  it("la app (src/app) no importa el camino de escritura", () => {
    const app = archivos(path.join(SRC, "app")).filter((a) => /precios\/intradia\/(guardar|depurar|ciclo)/.test(readFileSync(a, "utf8")));
    expect(app.map((a) => path.relative(SRC, a))).toEqual([]);
  });
});
