// M-1b (D1, re-revisión de seguridad): inv_app podía insertar, en una sola transacción, una carga, una fila con la llave de la v2 y
// un decreto v2 vigente en una clave SIN versiones; desde ahí la cadena (1..n) queda rota para siempre (CADENA_ROTA) y la base, de
// solo inserción y retiro, no la deja arreglar. Un BEFORE INSERT en dividendo_decretado rechaza, para todo rol que no tenga los
// privilegios del dueño, una versión mayor que 1 sin la anterior de la MISMA clave (usa el índice único dividendo_decretado_version_key:
// instrumento, anuncio, tipo, cuota y versión). Migración nueva, a mano, posterior a todas las anteriores. La conducta contra
// PostgreSQL: tests/integracion/decretos-permisos.test.ts. Puro.
import { createHash } from "node:crypto";
import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { leer008, ruta008 } from "./falsos";

const dirs = readdirSync(ruta008("prisma/migrations"), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
const nombre = dirs.find((d) => d.endsWith("_decretos_cadena"));
const crudo = nombre ? leer008(`prisma/migrations/${nombre}/migration.sql`) : "";
const codigo = crudo.replace(/--.*$/gm, "");
const guardian = leer008("scripts/verificar-esquema.sql");
const cuerpo = /CREATE FUNCTION "inv_decretos_version_previa"\(\)[\s\S]*?AS \$\$([\s\S]*?)\$\$;/.exec(codigo)?.[1] ?? "";

describe("migración *_decretos_cadena", () => {
  it("existe, es posterior a las demás salvo las de la moneda USD (DIV-USD; también a la de dividendo_yahoo) y nace con lock_timeout de 5 s", () => {
    expect(nombre).toBeDefined();
    expect(dirs.slice(dirs.indexOf(nombre!) + 1).map((d) => d.replace(/^\d+_/, ""))).toEqual(["moneda_usd", "moneda_usd_solo_decretos", "accion_plan_no_comprar_vender_tocar", "decision_sin_acciones_por_lado", "orden_puesta_en", "simulacion_guardada", "umbrales_senales", "umbrales_senales_banda_tolerancia", "series_trm_precios", "decretos_referencia_emisor", "movimientos_esperados", "comision_dividendo_tipos", "comision_dividendo_check"]);
    expect(nombre! > "20261128120000_dividendo_yahoo").toBe(true);
    expect(codigo).toMatch(/^\s*SET LOCAL lock_timeout = '5s';/);
  });

  it("aditiva: una función y un disparador; no toca ni revisa filas ni las migraciones anteriores", () => {
    for (const prohibido of [/\bDROP\b/i, /\bALTER\b/i, /\bTRUNCATE\b/i, /^\s*(UPDATE|DELETE|INSERT)\b/im, /SECURITY\s+DEFINER/i]) expect(codigo).not.toMatch(prohibido);
    expect([...codigo.matchAll(/CREATE FUNCTION/g)]).toHaveLength(1);
  });

  it("SECURITY INVOKER con search_path fijo; exime solo a quien tiene los privilegios del dueño", () => {
    expect(codigo).toMatch(/CREATE FUNCTION "inv_decretos_version_previa"\(\) RETURNS trigger LANGUAGE plpgsql\s+SET search_path = pg_catalog, public, pg_temp AS \$\$/);
    expect(cuerpo).toContain("pg_catalog.pg_has_role((SELECT c.relowner FROM pg_catalog.pg_class c WHERE c.oid OPERATOR(pg_catalog.=) TG_RELID), 'USAGE')");
  });

  it("rechaza version > 1 si no existe la anterior de la misma clave (por el índice dividendo_decretado_version_key)", () => {
    expect(cuerpo).toMatch(/NEW\.version > 1/);
    expect(cuerpo).toMatch(/NOT EXISTS \(\s*SELECT 1 FROM public\.dividendo_decretado p/);
    for (const c of ['p."instrumentoId" = NEW."instrumentoId"', 'p."fechaAnuncio" = NEW."fechaAnuncio"', "p.tipo = NEW.tipo", "p.cuota = NEW.cuota", "p.version = NEW.version - 1"]) expect(cuerpo, c).toContain(c);
    expect(cuerpo).toContain("ERRCODE = 'check_violation'");
  });

  it("un disparador BEFORE INSERT sobre dividendo_decretado", () => {
    expect(codigo).toMatch(/CREATE TRIGGER "dividendo_decretado_version_previa" BEFORE INSERT ON "dividendo_decretado" FOR EACH ROW EXECUTE FUNCTION "inv_decretos_version_previa"\(\);/);
  });
});

describe("el guardián vigila la cadena de versiones", () => {
  it("lista el disparador con su definición exacta y la función con el md5 de su código y su search_path", () => {
    expect(guardian).toContain("['dividendo_decretado', 'dividendo_decretado_version_previa', 'CREATE TRIGGER dividendo_decretado_version_previa BEFORE INSERT ON public.dividendo_decretado FOR EACH ROW EXECUTE FUNCTION inv_decretos_version_previa()']");
    const md5 = createHash("md5").update(cuerpo || "x").digest("hex");
    expect(guardian).toContain(`['inv_decretos_version_previa', '${md5}', 'search_path=pg_catalog, public, pg_temp']`);
  });
});
