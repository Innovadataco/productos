// INV-SPEC-18 · F1 (ROJO) · los módulos de esperados leen los decretos con DOS consultas, una por moneda (DECRETOS_EN_PESOS y DECRETOS_EN_USD), y la
// lectura de ANULADOS (la que no filtra por moneda, para saber qué esperados retirar) lleva su razón en la lista corta SIN_FILTRO_DE_MONEDA de
// lecturas-en-pesos.candado.test.ts. Esa prueba NO se afloja: aquí solo se exige que, cuando exista src/esperados/leer.ts (F2), su lectura sin moneda
// esté declarada allí, por lectura y con razón. Rojo mientras el módulo de lectura no exista.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { declaraMoneda, lecturasDe, type Lectura } from "./lecturas-de-decretos";

const RAIZ = path.join(__dirname, "..", "..", "..", "..");
const ESPERADOS = path.join(RAIZ, "src", "esperados");
const CANDADO = readFileSync(path.join(__dirname, "lecturas-en-pesos.candado.test.ts"), "utf8");

function archivos(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? archivos(path.join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(dir, e.name)] : []));
}
const rel = (f: string) => path.relative(RAIZ, f).split(path.sep).join("/");

const lecturas = archivos(ESPERADOS).flatMap((f) => lecturasDe(readFileSync(f, "utf8")).map((l) => ({ ...l, llave: `${rel(f)}#${l.indice}` })));
const porMoneda = (moneda: "DECRETOS_EN_PESOS" | "DECRETOS_EN_USD") => lecturas.filter((l) => l.donde !== null && new RegExp(`\\.\\.\\.\\s*${moneda}\\b`).test(l.donde));

/** Lo que dice la lista corta del candado vigente sobre src/esperados/: llave → razón. Se lee del texto del candado (no se importa ni se toca). */
function listaCortaDeEsperados(): Map<string, string> {
  const bloque = /const SIN_FILTRO_DE_MONEDA[^=]*=\s*\{([\s\S]*?)\n\};/.exec(CANDADO)?.[1] ?? "";
  return new Map([...bloque.matchAll(/^\s*"(src\/esperados\/[^"#]+#\d+)":\s*"((?:[^"\\]|\\.)*)"/gm)].map((m) => [m[1]!, m[2]!]));
}

describe("los esperados leen los decretos por moneda", () => {
  it("el módulo de lectura de esperados existe y lee dividendo_decretado", () => {
    expect(lecturas.length, "src/esperados/ no lee ningún decreto todavía").toBeGreaterThanOrEqual(2);
  });

  it("hay una consulta con DECRETOS_EN_PESOS y otra con DECRETOS_EN_USD (dos consultas, una por moneda)", () => {
    expect(porMoneda("DECRETOS_EN_PESOS").length, "falta la lectura en pesos").toBe(1);
    expect(porMoneda("DECRETOS_EN_USD").length, "falta la lectura en USD").toBe(1);
  });

  it("ninguna lectura de esperados usa DECRETOS_QUE_CUENTAN a secas para un monto (solo el filtro por moneda o la lista corta)", () => {
    for (const l of lecturas) expect(declaraMoneda(l) || listaCortaDeEsperados().has(l.llave), `${l.llave} sin moneda y sin declarar`).toBe(true);
  });

  it("la lectura de los ANULADOS (`anulada: true`, sin moneda) está en la lista corta SIN_FILTRO_DE_MONEDA, por lectura y con su razón", () => {
    const anuladas: Lectura[] = lecturas.filter((l) => l.donde !== null && /\banulada\s*:\s*true\b/.test(l.donde));
    expect(anuladas.length, "falta la lectura de los decretos anulados").toBeGreaterThanOrEqual(1);
    const corta = listaCortaDeEsperados();
    for (const l of lecturas.filter((x) => anuladas.includes(x))) {
      expect(declaraMoneda(l), `${l.llave} declara moneda: no es una lectura sin moneda`).toBe(false);
      expect(corta.has(l.llave), `${l.llave} falta en SIN_FILTRO_DE_MONEDA`).toBe(true);
      expect((corta.get(l.llave) ?? "").trim().length, `${l.llave} sin razón`).toBeGreaterThan(10);
    }
  });

  it("la lista corta no tiene lecturas de esperados de más: cada llave existe y no declara moneda", () => {
    const porLlave = new Map(lecturas.map((l) => [l.llave, l]));
    for (const llave of listaCortaDeEsperados().keys()) {
      const l = porLlave.get(llave);
      expect(l, `${llave} ya no es una lectura de decretos`).toBeDefined();
      expect(declaraMoneda(l!), `${llave} ya declara su moneda: sáquela de la lista`).toBe(false);
    }
  });

  it("control positivo: el lector de la lista corta ve las entradas que ya existen en el candado vigente", () => {
    const bloque = /const SIN_FILTRO_DE_MONEDA[^=]*=\s*\{([\s\S]*?)\n\};/.exec(CANDADO)?.[1] ?? "";
    expect(bloque).toContain("src/datos-oficiales/decretos/leer.ts#1");
  });
});
