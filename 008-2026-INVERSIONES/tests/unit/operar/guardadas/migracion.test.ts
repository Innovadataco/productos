// D-038 R1 · la migración de simulacion_guardada (texto, sin base): lo escrito a mano que Prisma no modela. Que muerdan en una
// PostgreSQL real lo prueban tests/integracion/operar/simulacion-guardada-tabla.test.ts y tests/integracion/guardian-esquema.test.ts.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ruta008 } from "../../produccion/falsos";

const dir = ruta008("prisma/migrations");
const carpeta = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && /^\d{14}_simulacion_guardada$/.test(d.name));
const crudo = carpeta.length === 1 ? readFileSync(path.join(dir, carpeta[0]!.name, "migration.sql"), "utf8") : "";
const sql = crudo.replace(/--.*$/gm, "");

const CHECKS = [
  "cantidad", "comisionista", "formato", "fuente", "huella", "instrumento", "json", "lado", "nemotecnico", "numero", "precio_limite",
  "precio_usado", "reproduccion", "saldo", "tamano",
].map((c) => `simulacion_guardada_${c}_chk`);

describe("migración *_simulacion_guardada", () => {
  it("existe exactamente una, ordenada después de las demás salvo las de los umbrales de señales (D-039)", () => {
    expect(carpeta).toHaveLength(1);
    const todas = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
    expect(todas.slice(todas.indexOf(carpeta[0]!.name) + 1).map((d) => d.replace(/^\d+_/, ""))).toEqual(["umbrales_senales", "umbrales_senales_banda_tolerancia", "series_trm_precios", "decretos_referencia_emisor", "movimientos_esperados", "comision_dividendo_tipos", "comision_dividendo_check"]);
  });

  it("empieza con el tope de espera de candados (SET LOCAL lock_timeout = '5s')", () => {
    expect(sql).toMatch(/SET LOCAL lock_timeout = '5s';/);
    expect(sql.indexOf("SET LOCAL lock_timeout")).toBeLessThan(sql.indexOf("CREATE TABLE"));
  });

  it("crea la tabla, el índice único del número y el de (usuarioId, creadaEn)", () => {
    expect(sql).toMatch(/CREATE TABLE "simulacion_guardada"/);
    expect(sql).toMatch(/CREATE UNIQUE INDEX "simulacion_guardada_numero_key" ON "simulacion_guardada"\("numero"\)/);
    expect(sql).toMatch(/CREATE INDEX "simulacion_guardada_usuarioId_creadaEn_idx" ON "simulacion_guardada"\("usuarioId", "creadaEn"\)/);
  });

  it("el número sale de una secuencia de la base y la hora de clock_timestamp()", () => {
    expect(sql).toMatch(/"numero" BIGSERIAL|nextval\(/);
    expect(sql).toMatch(/"creadaEn" TIMESTAMPTZ\(6\) NOT NULL DEFAULT clock_timestamp\(\)/);
  });

  it("una sola llave foránea, la del usuario con RESTRICT, y ninguna a las tablas de precios (se depuran)", () => {
    const llaves = [...sql.matchAll(/ADD CONSTRAINT "([^"]+)" FOREIGN KEY[^;]*;/g)];
    expect(llaves.map((m) => m[1])).toEqual(["simulacion_guardada_usuarioId_fkey"]);
    expect(llaves[0]![0]).toMatch(/REFERENCES "usuario"\("id"\) ON DELETE RESTRICT ON UPDATE RESTRICT/);
    expect(sql).not.toMatch(/REFERENCES\s+"?precio_/i);
    expect(sql).not.toMatch(/REFERENCES\s+"?instrumento"?/i);
  });

  it.each(CHECKS)("CHECK con nombre: %s", (nombre) => {
    expect(sql).toMatch(new RegExp(`ADD CONSTRAINT "${nombre}" CHECK \\(`));
  });

  it("no hay más CHECK que esos (la lista del guardián debe coincidir)", () => {
    const nombres = [...sql.matchAll(/ADD CONSTRAINT "([^"]+)" CHECK/g)].map((m) => m[1]).sort();
    expect(nombres).toEqual([...CHECKS].sort());
  });

  it("los topes de tamaño del jsonb: 8 KiB entradas, 4 KiB precio, 8 KiB versiones, 64 KiB resultado", () => {
    const t = /ADD CONSTRAINT "simulacion_guardada_tamano_chk" CHECK \(([\s\S]*?)\);/.exec(sql)![1]!;
    expect(t).toMatch(/octet_length\("entradas"::text\) <= 8192/);
    expect(t).toMatch(/octet_length\("precio"::text\) <= 4096/);
    expect(t).toMatch(/octet_length\("versiones"::text\) <= 8192/);
    expect(t).toMatch(/octet_length\("resultado"::text\) <= 65536/);
  });

  it("la fuente del precio, el lado y el comisionista son listas cerradas", () => {
    expect(sql).toMatch(/"fuentePrecio" IN \('ESCRITO_TRII', 'YAHOO', 'ULTIMO_CIERRE', 'SIN_CIERRE'\)/);
    expect(sql).toMatch(/"lado" IN \('COMPRAR', 'VENDER'\)/);
    expect(sql).toMatch(/"comisionista" IN \('TRII', 'AV'\)/);
    expect(sql).toMatch(/\("fuentePrecio" = 'SIN_CIERRE'\) = \("precioUsado" IS NULL\)/);
  });

  describe("funciones y disparadores", () => {
    it("dos funciones, sin SECURITY DEFINER y con el search_path fijo", () => {
      const f = [...sql.matchAll(/CREATE FUNCTION "([^"]+)"\(\) RETURNS trigger LANGUAGE plpgsql\s*SET search_path = pg_catalog, public, pg_temp AS \$\$/g)].map((m) => m[1]);
      expect(f.sort()).toEqual(["inv_simulacion_guardada_inmutable", "inv_simulacion_guardada_insercion"]);
      expect(sql).not.toMatch(/SECURITY\s+DEFINER/i);
    });

    it("tres disparadores: solo inserción (UPDATE y DELETE por fila), sin TRUNCATE (por sentencia) e inserción", () => {
      expect(sql).toContain('CREATE TRIGGER "simulacion_guardada_solo_insercion" BEFORE UPDATE OR DELETE ON "simulacion_guardada" FOR EACH ROW EXECUTE FUNCTION "inv_simulacion_guardada_inmutable"();');
      expect(sql).toContain('CREATE TRIGGER "simulacion_guardada_sin_truncate" BEFORE TRUNCATE ON "simulacion_guardada" FOR EACH STATEMENT EXECUTE FUNCTION "inv_simulacion_guardada_inmutable"();');
      expect(sql).toContain('CREATE TRIGGER "simulacion_guardada_insercion" BEFORE INSERT ON "simulacion_guardada" FOR EACH ROW EXECUTE FUNCTION "inv_simulacion_guardada_insercion"();');
    });

    it("el disparador de solo inserción es PROPIO: sin la salida inv.reversion, mensaje fijo (sin NEW ni OLD) y restrict_violation", () => {
      const cuerpo = /CREATE FUNCTION "inv_simulacion_guardada_inmutable"[\s\S]*?\$\$([\s\S]*?)\$\$;/.exec(sql)![1]!;
      expect(cuerpo).not.toMatch(/reversion/);
      expect(cuerpo).not.toMatch(/\b(NEW|OLD)\b/);
      expect(cuerpo).toMatch(/restrict_violation/);
      expect(sql).not.toMatch(/EXECUTE FUNCTION "?inv_solo_insercion/);
    });

    it("la inserción exige el rol DUENO (check_violation) y pone la hora para todo rol que no sea el dueño de la tabla", () => {
      const cuerpo = /CREATE FUNCTION "inv_simulacion_guardada_insercion"[\s\S]*?\$\$([\s\S]*?)\$\$;/.exec(sql)![1]!;
      expect(cuerpo).toMatch(/u\."rol" = 'DUENO'/);
      expect(cuerpo).toMatch(/check_violation/);
      expect(cuerpo).toMatch(/NEW\."creadaEn" := clock_timestamp\(\)/);
      expect(cuerpo).toMatch(/pg_has_role\(/);
    });
  });
});
