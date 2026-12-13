// Candado: las validaciones de src/datos-oficiales/decretos/filas.ts son espejo exacto de las reglas de
// dividendo_decretado (migración 20261122030100_datos_oficiales y schema.prisma). Si la base rechazara algo que el
// lector deja pasar, el rechazo llegaría a mitad de la transacción, después de retirar la versión anterior (se
// desharía, pero el dueño vería un error de la base en vez de la línea y el código). Si una de las dos cambia, esta
// prueba obliga a cambiar la otra.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CUOTA_MAX, CUOTA_MIN, ESCALA_VALOR, MAX_NOTA, MAX_REFERENCIA, REFERENCIAS_OFICIALES } from "@/datos-oficiales/decretos/filas";
import { MONEDAS_DECRETO } from "@/datos-oficiales/decretos/moneda";

const RAIZ = path.join(__dirname, "..", "..", "..", "..");
const SQL = readFileSync(path.join(RAIZ, "prisma", "migrations", "20261122030100_datos_oficiales", "migration.sql"), "utf8");
const ESQUEMA = readFileSync(path.join(RAIZ, "prisma", "schema.prisma"), "utf8");

/** El texto de una restricción ADD CONSTRAINT "<nombre>" hasta su punto y coma. */
function restriccion(nombre: string): string {
  const inicio = SQL.indexOf(`ADD CONSTRAINT "${nombre}"`);
  expect(inicio, nombre).toBeGreaterThan(-1);
  return SQL.slice(inicio, SQL.indexOf(";", inicio));
}

describe("decretos · el lector es espejo de las reglas de la base", () => {
  it("la referencia oficial: los mismos tres patrones, carácter por carácter, y el mismo tope", () => {
    const check = restriccion("dividendo_decretado_referencia_chk");
    const patrones = [...check.matchAll(/~ '([^']+)'/g)].map((m) => m[1]);
    expect(patrones).toEqual([...REFERENCIAS_OFICIALES]);
    expect(check).toContain(`char_length("referenciaOficial") <= ${MAX_REFERENCIA}`);
  });

  it("la cuota, la nota y la escala del valor por acción", () => {
    expect(restriccion("dividendo_decretado_cuota_chk")).toContain(`"cuota" BETWEEN ${CUOTA_MIN} AND ${CUOTA_MAX}`);
    expect(restriccion("dividendo_decretado_nota_chk")).toContain(`char_length("nota") <= ${MAX_NOTA}`);
    expect(ESQUEMA).toMatch(new RegExp(`valorPorAccion\\s+Decimal\\s+@db\\.Decimal\\(20, ${ESCALA_VALOR}\\)`));
  });

  it("las fechas (anuncio ≤ ex ≤ pago) y el valor positivo siguen siendo las reglas de la base", () => {
    expect(restriccion("dividendo_decretado_fechas_chk")).toContain(`"fechaAnuncio" <= "fechaEx" AND "fechaEx" <= "fechaPago"`);
    expect(restriccion("dividendo_decretado_valor_chk")).toContain(`"valorPorAccion" > 0`);
    expect(restriccion("dividendo_decretado_anulada_chk")).toContain(`"version" >= 2 AND "nota" IS NOT NULL`);
  });
});

describe("decretos · la moneda (DIV-USD): el lector es espejo del enum de la base", () => {
  const enumDelEsquema = (): string[] => {
    const m = /enum Moneda \{([^}]*)\}/.exec(ESQUEMA);
    return m ? m[1]!.split(/\s+/).filter((x) => x !== "") : [];
  };
  const migraciones = readdirSync(path.join(RAIZ, "prisma", "migrations"), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  const sqlDe = (nombre: string) => readFileSync(path.join(RAIZ, "prisma", "migrations", nombre, "migration.sql"), "utf8").replace(/--.*$/gm, "");

  it("las monedas que admite el lector son EXACTAMENTE las del enum Moneda del esquema", () => {
    expect(enumDelEsquema()).toEqual([...MONEDAS_DECRETO]);
  });

  it("una migración agrega USD al enum Moneda, SOLA (un valor nuevo de un enum no se usa en la transacción en que nace)", () => {
    const con = migraciones.filter((m) => /ALTER\s+TYPE\s+"Moneda"\s+ADD\s+VALUE\s+'USD'/i.test(sqlDe(m)));
    expect(con).toHaveLength(1);
    const sentencias = sqlDe(con[0]!).split(";").map((x) => x.trim()).filter((x) => x !== "");
    expect(sentencias).toHaveLength(1);
  });

  it("otra migración, POSTERIOR, deja la moneda de las demás tablas en COP con un CHECK (USD es solo de los decretos)", () => {
    const agrega = migraciones.find((m) => /ADD\s+VALUE\s+'USD'/i.test(sqlDe(m)))!;
    const despues = migraciones.filter((m) => m > agrega && /_moneda_cop_chk/.test(sqlDe(m)));
    expect(despues).toHaveLength(1);
    const sql = sqlDe(despues[0]!);
    for (const tabla of ["instrumento", "movimiento_caja", "orden", "dividendo", "ajuste_caja", "precio_cierre"]) {
      expect(sql, tabla).toMatch(new RegExp(`ALTER TABLE "${tabla}" ADD CONSTRAINT "${tabla}_moneda_cop_chk" CHECK \\("moneda" = 'COP'\\)`));
    }
    expect(sql).not.toMatch(/dividendo_decretado/);
  });
});
