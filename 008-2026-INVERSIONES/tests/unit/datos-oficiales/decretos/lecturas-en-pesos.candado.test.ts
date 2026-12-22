// Candado (DIV-USD): un decreto en USD NUNCA entra a una cifra en pesos. CADA lectura de dividendo_decretado en src/ y scripts/ lleva
// DECRETOS_EN_PESOS (la cuenta en pesos) o DECRETOS_EN_USD (lo que se muestra aparte) DENTRO de su where; no basta con que el archivo
// lo nombre en otra parte. Una lectura que no lo lleva (porque reparte por moneda, solo mira fechas o cuenta filas) se lista POR
// LECTURA («archivo#n», la n-ésima del archivo) con su razón; no se exime ningún archivo entero. Las lecturas son las de
// lecturas-de-decretos.ts: findMany, findFirst, findUnique, *OrThrow, aggregate, groupBy, count, $queryRaw, la relación
// dividendosDecretados en include/select, y la tabla desestructurada o guardada en una variable.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DECRETOS_EN_PESOS, DECRETOS_EN_USD, DECRETOS_QUE_CUENTAN } from "@/datos-oficiales/decretos/vigentes";
import { declaraMoneda, lecturasDe } from "./lecturas-de-decretos";

const RAIZ = path.join(__dirname, "..", "..", "..", "..");
const CARPETAS = ["src", "scripts"].map((c) => path.join(RAIZ, c));

function archivos(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? archivos(path.join(dir, e.name)) : /\.(?:tsx?|mjs|js)$/.test(e.name) ? [path.join(dir, e.name)] : []));
}
const rel = (f: string) => path.relative(RAIZ, f).split(path.sep).join("/");

/** Lecturas que NO filtran por moneda a propósito, UNA POR UNA («archivo#n»), cada una con su razón. */
const SIN_FILTRO_DE_MONEDA: Readonly<Record<string, string>> = {
  "src/dividendos/leer.ts#1": "el filtro de las especies del panel (`dividendosDecretados: { some: {} }`): solo pregunta si la especie tiene algún decreto, de cualquier moneda, para ponerle su nombre; no lee ni suma ninguna cifra",
  "src/datos-oficiales/decretos/vigentes.ts#1": "leerFechasDeDecretos lee solo especie y fechas (la ex de un pago de Trii en pesos de un decreto en USD): no hay cifra",
  "src/datos-oficiales/decretos/leer.ts#1": "leerDecretosDelCruce trae los decretos con su moneda: el cruce reparte por moneda y nunca suma COP con USD (cruce.ts)",
  "src/datos-oficiales/decretos/leer.ts#2": "decretosConTenencia recibe `donde` de quien llama (proximosEnPesos o proximosEnUsd): cada uno pone su moneda",
  "src/datos-oficiales/decretos/guardar.ts#1": "leerVersiones: el camino único de escritura relee todas las versiones, de cualquier moneda",
  "src/datos-oficiales/decretos/historial.ts#1": "el libro de versiones de D1: todas, cada una con su moneda",
  "src/app/datos-oficiales/datos.ts#1": "lee la referencia y la versión de los decretos del cruce por su id: no hay cifra",
  "src/alertas/leer-entrada.ts#1": "FECHA_EX: solo fechas e ids; el aviso de una fecha ex vale en cualquier moneda",
  "src/esperados/leer.ts#3": "los decretos ANULADOS vigentes de los esperados: un anulado no afirma ningún monto (su esperado sale ANULADO, sin bruto ni pesos); solo hace falta que la clave exista para retirar el esperado vigente, sea cual sea su moneda",
};

const lecturas = CARPETAS.flatMap(archivos).flatMap((f) => lecturasDe(readFileSync(f, "utf8")).map((l) => ({ ...l, llave: `${rel(f)}#${l.indice}` })));

describe("decretos en USD · ninguna lectura de pesos los incluye", () => {
  it("el control positivo encuentra las lecturas conocidas", () => {
    const llaves = lecturas.map((l) => l.llave.replace(/#\d+$/, ""));
    for (const esperado of ["src/dividendos/leer.ts", "src/proyecciones/leer.ts", "src/operar/hoja/leer.ts", "src/datos-oficiales/decretos/leer.ts"]) expect(llaves, esperado).toContain(esperado);
    expect(lecturas.length).toBeGreaterThanOrEqual(11);
  });

  it("cada lectura lleva DECRETOS_EN_PESOS o DECRETOS_EN_USD en su where, o está en la lista corta con su razón", () => {
    const sinMoneda = lecturas.filter((l) => !declaraMoneda(l) && !(l.llave in SIN_FILTRO_DE_MONEDA)).map((l) => `${l.llave} (${l.texto})`);
    expect(sinMoneda, "lecturas de decretos sin decir su moneda").toEqual([]);
  });

  it("la lista corta no tiene lecturas de más: cada una existe, no declara moneda y tiene su razón", () => {
    const porLlave = new Map(lecturas.map((l) => [l.llave, l]));
    for (const [llave, razon] of Object.entries(SIN_FILTRO_DE_MONEDA)) {
      const l = porLlave.get(llave);
      expect(l, `${llave} ya no es una lectura de decretos`).toBeDefined();
      expect(declaraMoneda(l!), `${llave} ya declara su moneda: sáquela de la lista`).toBe(false);
      expect(razon.trim().length, llave).toBeGreaterThan(10);
    }
  });

  it("DECRETOS_QUE_CUENTAN a secas solo se usa donde no se suma en pesos", () => {
    const conViejo = CARPETAS.flatMap(archivos).filter((f) => /\.\.\.\s*DECRETOS_QUE_CUENTAN/.test(readFileSync(f, "utf8"))).map(rel);
    for (const f of conViejo) expect(Object.keys(SIN_FILTRO_DE_MONEDA).some((k) => k.startsWith(`${f}#`)), `${f} usa DECRETOS_QUE_CUENTAN sin moneda`).toBe(true);
  });

  it("los filtros: pesos agrega moneda COP, USD agrega moneda USD, y los dos conservan vigente y no anulado; están congelados", () => {
    expect(DECRETOS_EN_PESOS).toEqual({ ...DECRETOS_QUE_CUENTAN, moneda: "COP" });
    expect(DECRETOS_EN_USD).toEqual({ ...DECRETOS_QUE_CUENTAN, moneda: "USD" });
    expect(Object.isFrozen(DECRETOS_EN_PESOS)).toBe(true);
    expect(Object.isFrozen(DECRETOS_EN_USD)).toBe(true);
  });
});

describe("el candado no se esquiva (el detector de lecturas, con trampas)", () => {
  const lee = (codigo: string) => lecturasDe(codigo);
  const limpia = (codigo: string) => lee(codigo).every(declaraMoneda) && lee(codigo).length > 0;

  it("un archivo que nombra el filtro en OTRA lectura no ampara a la que no lo lleva", () => {
    const dos = `const a = await db.dividendoDecretado.findMany({ where: { ...DECRETOS_EN_PESOS } });\nconst b = await db.dividendoDecretado.findMany({ where: { id: "x" } });`;
    expect(lee(dos).map(declaraMoneda)).toEqual([true, false]);
  });

  it("el filtro fuera del where (en el select, un comentario o el orderBy) no cuenta", () => {
    expect(limpia("db.dividendoDecretado.findMany({ where: { id: 1 }, select: { x: DECRETOS_EN_USD } })")).toBe(false);
    expect(limpia("db.dividendoDecretado.findMany({ where: { id: 1 } }) // DECRETOS_EN_PESOS")).toBe(false);
    expect(limpia("db.dividendoDecretado.findMany({ where: { id: 1, ...DECRETOS_EN_PESOS } })")).toBe(true);
  });

  it("todos los métodos de lectura cuentan: findUnique, findFirstOrThrow, findUniqueOrThrow, aggregate, groupBy y count", () => {
    for (const m of ["findMany", "findFirst", "findFirstOrThrow", "findUnique", "findUniqueOrThrow", "aggregate", "groupBy", "count"]) {
      expect(lee(`db.dividendoDecretado.${m}({ where: { id: 1 } })`), m).toHaveLength(1);
      expect(limpia(`db.dividendoDecretado.${m}({ where: { id: 1 } })`), m).toBe(false);
    }
  });

  it("los saltos de línea y el encadenado opcional no la esconden", () => {
    expect(lee("tx\n  .dividendoDecretado\n  .findMany(\n    { where: { id: 1 } }\n  )")).toHaveLength(1);
    expect(lee("tx?.dividendoDecretado?.findMany({ where: { id: 1 } })")).toHaveLength(1);
  });

  it("una lectura sin where es una lectura sin moneda", () => {
    const [l] = lee("db.dividendoDecretado.findMany({ orderBy: { id: 'asc' } })");
    expect(l).toMatchObject({ tipo: "METODO", donde: null });
    expect(declaraMoneda(l!)).toBe(false);
  });

  it("la tabla desestructurada o guardada en una variable no se puede seguir: cuenta como lectura sin moneda", () => {
    for (const codigo of ["const { dividendoDecretado } = db;", "const t = db.dividendoDecretado; await t.findMany();", "usar(db.dividendoDecretado)"]) {
      const ls = lee(codigo);
      expect(ls.length, codigo).toBeGreaterThan(0);
      expect(ls.every(declaraMoneda), codigo).toBe(false);
    }
  });

  it("la relación dividendosDecretados en include o select cuenta (con su where, o sin él)", () => {
    expect(lee("db.instrumento.findMany({ include: { dividendosDecretados: true } })")).toMatchObject([{ tipo: "RELACION", donde: null }]);
    expect(lee("db.instrumento.findMany({ select: { dividendosDecretados: { select: { id: true } } } })")).toMatchObject([{ tipo: "RELACION", donde: null }]);
    expect(limpia("db.instrumento.findMany({ include: { dividendosDecretados: { where: { ...DECRETOS_EN_PESOS } } } })")).toBe(true);
  });

  it("$queryRaw sobre dividendo_decretado cuenta y exige la moneda en el SQL", () => {
    expect(lee("db.$queryRaw`SELECT sum(\"valorPorAccion\") FROM dividendo_decretado`")).toMatchObject([{ tipo: "SQL" }]);
    expect(limpia("db.$queryRaw`SELECT sum(\"valorPorAccion\") FROM dividendo_decretado`")).toBe(false);
    expect(limpia("db.$queryRaw`SELECT sum(\"valorPorAccion\") FROM dividendo_decretado WHERE moneda = 'COP'`")).toBe(true);
    expect(lee("db.$queryRaw`SELECT 1 FROM instrumento`")).toEqual([]);
  });

  it("las escrituras no son lecturas", () => {
    expect(lee("tx.dividendoDecretado.create({ data })")).toEqual([]);
    expect(lee("tx.dividendoDecretado.updateMany({ where: { id }, data })")).toEqual([]);
  });

  it("los tipos y las cadenas con el nombre no cuentan", () => {
    expect(lee('db: Pick<PrismaClient, "dividendoDecretado" | "instrumento">')).toEqual([]);
  });
});
