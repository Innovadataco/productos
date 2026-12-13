// Prueba espejo (D-039 F1): los CHECK de umbral_senal_version (migración *_umbrales_senales) repiten los rangos de RANGOS_UMBRALES_SENALES
// (src/operar/senales/umbrales.ts) y la siembra v1 es la aprobada. Si cambia uno sin el otro, esta prueba falla. (Que los CHECK muerdan en
// una base real lo prueba tests/integracion/umbrales-senales-esquema.test.ts.)
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { RANGOS_UMBRALES_SENALES, type CampoUmbralSenal } from "@/operar/senales/umbrales";

const raiz = path.resolve(__dirname, "../../../..");
const carpeta = readdirSync(path.join(raiz, "prisma/migrations")).find((n) => n.endsWith("_umbrales_senales"));
const sql = carpeta === undefined ? "" : readFileSync(path.join(raiz, "prisma/migrations", carpeta, "migration.sql"), "utf8").replace(/--.*$/gm, "");
// E3' T1: la tolerancia de la banda llega en una migración aparte (aditiva), que también lleva su CHECK.
const carpetaTol = readdirSync(path.join(raiz, "prisma/migrations")).find((n) => n.endsWith("_umbrales_senales_banda_tolerancia"));
const sqlTolCrudo = carpetaTol === undefined ? "" : readFileSync(path.join(raiz, "prisma/migrations", carpetaTol, "migration.sql"), "utf8");
const sqlTol = sqlTolCrudo.replace(/--.*$/gm, "");

function limitesDe(campo: string): { min: number; max: number } | null {
  const m = new RegExp(`CHECK \\("${campo}" >= ([0-9.]+) AND "${campo}" <= ([0-9.]+)\\)`).exec(`${sql}\n${sqlTol}`);
  return m === null ? null : { min: Number(m[1]), max: Number(m[2]) };
}

const CAMPOS = Object.keys(RANGOS_UMBRALES_SENALES) as CampoUmbralSenal[];

describe("umbral_senal_version · espejo de src/operar/senales/umbrales.ts", () => {
  it("la migración existe, es posterior a la de simulacion_guardada y crea la tabla", () => {
    expect(carpeta).toBeDefined();
    expect(Number(carpeta!.split("_")[0])).toBeGreaterThan(20261204160000);
    expect(sql).toContain('CREATE TABLE "umbral_senal_version"');
  });

  it("los rangos aprobados: días 1 a 60, comisión 0,10 a 5, historia 1 a 50, puntas 0,10 a 20, banda 1 a 50, tolerancia 0 a 1", () => {
    expect(RANGOS_UMBRALES_SENALES).toEqual({
      dividendoDiasAviso: { min: 1, max: 60, entero: true },
      comisionPctAviso: { min: 0.1, max: 5, entero: false },
      historiaDistanciaPctAviso: { min: 1, max: 50, entero: false },
      puntasDiferenciaPctAviso: { min: 0.1, max: 20, entero: false },
      puntasBandaPct: { min: 1, max: 50, entero: false },
      puntasBandaToleranciaPct: { min: 0, max: 1, entero: false },
    });
  });

  it.each(CAMPOS)("la CHECK de %s es el rango del código", (campo) => {
    expect(limitesDe(campo)).toEqual({ min: RANGOS_UMBRALES_SENALES[campo].min, max: RANGOS_UMBRALES_SENALES[campo].max });
  });

  it("control positivo: el análisis detecta un rango distinto", () => {
    expect(limitesDe("comisionPctAviso")).not.toEqual({ min: 1, max: 5 });
  });

  it("cada umbral del código es una columna de la tabla, y no sobra ninguna de umbral", () => {
    const tabla = /CREATE TABLE "umbral_senal_version" \(([\s\S]*?)\n\);/.exec(sql)?.[1] ?? "";
    const columnas = [...tabla.matchAll(/^\s+"(\w+)"/gm)].map((m) => m[1]!).filter((c) => !["id", "version", "motivo", "autorId", "creadaEn"].includes(c));
    const agregadas = [...sqlTol.matchAll(/ADD COLUMN "(\w+)"/g)].map((m) => m[1]!);
    expect([...columnas, ...agregadas].sort()).toEqual([...CAMPOS].sort());
  });

  it("la siembra v1 vale 15, 1, 10, 2 y 10 (banda) y cabe en su rango", () => {
    const m = /INSERT INTO "umbral_senal_version"[\s\S]*?VALUES \(([^)]*)\)/.exec(sql)?.[1] ?? "";
    // En el orden de las columnas: id, version, dividendo, comisión, historia, puntas, banda.
    expect(m).toMatch(/^'[^']+', 1, 15, 1, 10, 2, 10, '/);
    const valores = { dividendoDiasAviso: 15, comisionPctAviso: 1, historiaDistanciaPctAviso: 10, puntasDiferenciaPctAviso: 2, puntasBandaPct: 10, puntasBandaToleranciaPct: 0.5 };
    for (const c of CAMPOS) expect(valores[c] >= RANGOS_UMBRALES_SENALES[c].min && valores[c] <= RANGOS_UMBRALES_SENALES[c].max, c).toBe(true);
  });

  it("la migración trae el disparador de la secuencia (mayor + 1, sin tope) y NO un CHECK con tope de versión", () => {
    expect(sql).toMatch(/CREATE TRIGGER "umbral_senal_version_secuencia" BEFORE INSERT ON "umbral_senal_version"/);
    expect(sql).toMatch(/CREATE FUNCTION "inv_umbral_senal_version_secuencia"\(\)/);
    expect(sql).toMatch(/COALESCE\(MAX\((?:\w+\.)?"version"\), ?0\)/i);
    expect(sql).toContain("USING ERRCODE = 'check_violation'");
    expect(sql).not.toMatch(/"version" <= \d/);
  });

  it("el autor nulo solo cabe en la v1 (CHECK) y la migración trae sus tres disparadores", () => {
    expect(sql).toContain('CHECK ("autorId" IS NOT NULL OR "version" = 1)');
    expect(sql).toMatch(/CREATE TRIGGER "umbral_senal_version_solo_insercion" BEFORE UPDATE OR DELETE ON "umbral_senal_version"/);
    expect(sql).toMatch(/CREATE TRIGGER "umbral_senal_version_instante" BEFORE INSERT ON "umbral_senal_version"/);
    expect(sql).toMatch(/CREATE TRIGGER "umbral_senal_version_autor" BEFORE INSERT ON "umbral_senal_version"/);
  });
});

describe("umbral_senal_version · la migración *_umbrales_senales_banda_tolerancia (E3' T1, PROVISIONAL, GATE 1 #4)", () => {
  it("existe y es posterior a la de F1", () => {
    expect(carpetaTol).toBeDefined();
    expect(carpetaTol! > carpeta!).toBe(true);
    expect(carpetaTol).toBe("20261209140000_umbrales_senales_banda_tolerancia");
  });

  it("nace con lock_timeout de 5 s y agrega la columna DECIMAL(5,2) NOT NULL con 0.50 y sin dejarlo: ADD con DEFAULT, luego DROP DEFAULT", () => {
    expect(sqlTol).toMatch(/^\s*SET LOCAL lock_timeout = '5s';/);
    const add = sqlTol.indexOf('ALTER TABLE "umbral_senal_version" ADD COLUMN "puntasBandaToleranciaPct" DECIMAL(5,2) NOT NULL DEFAULT 0.50;');
    const drop = sqlTol.indexOf('ALTER TABLE "umbral_senal_version" ALTER COLUMN "puntasBandaToleranciaPct" DROP DEFAULT;');
    expect(add).toBeGreaterThan(-1);
    expect(drop).toBeGreaterThan(add);
  });

  it("la CHECK se llama umbral_senal_version_banda_tolerancia_chk y es de 0 a 1", () => {
    expect(sqlTol).toMatch(/ADD CONSTRAINT "umbral_senal_version_banda_tolerancia_chk"\s+CHECK \("puntasBandaToleranciaPct" >= 0 AND "puntasBandaToleranciaPct" <= 1\);/);
    expect(limitesDe("puntasBandaToleranciaPct")).toEqual({ min: 0, max: 1 });
  });

  it("es aditiva: sin UPDATE, DELETE, INSERT, DROP de objetos, TRUNCATE ni funciones ni disparadores", () => {
    for (const prohibido of [/^\s*(UPDATE|DELETE|INSERT)\b/im, /\bDROP\s+(TABLE|TRIGGER|FUNCTION|CONSTRAINT|COLUMN)\b/i, /\bTRUNCATE\b/i, /CREATE\s+(FUNCTION|TRIGGER)/i, /DISABLE\s+TRIGGER/i]) expect(sqlTol).not.toMatch(prohibido);
  });

  it("sus comentarios dicen PROVISIONAL y GATE 1 #4 (la tolerancia se valida con la captura de Jelk)", () => {
    expect(sqlTolCrudo).toMatch(/PROVISIONAL/);
    expect(sqlTolCrudo).toMatch(/GATE 1 #4/);
  });
});
