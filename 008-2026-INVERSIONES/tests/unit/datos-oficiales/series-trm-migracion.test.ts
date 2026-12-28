// Candado de la migración *_series_trm_precios: el disparador que acota lo que inv_precios puede escribir en valor_serie_oficial
// (solo la TRM de la SFC). Las constantes del SQL (fuente, banda, largo de la vigencia, adelanto) se copian del catálogo
// (src/datos-oficiales/catalogo.ts): si el catálogo cambia sin una migración nueva, o al revés, esto se pone rojo antes de que el
// servicio de precios empiece a fallar con GUARDADO_ERROR (o a dejar pasar lo que no debe). Solo mira el texto; la conducta real la
// prueba tests/integracion/series-trm-precios.test.ts contra PostgreSQL.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ADELANTO_TRM_DIAS, MAX_DIAS_VIGENCIA_TRM, serieDelCatalogo } from "@/datos-oficiales/catalogo";
import { MARGEN_TRM_DIAS } from "@/datos-oficiales/fuentes/actualizar-trm";

const raiz = fileURLToPath(new URL("../../../", import.meta.url));
const dirMigraciones = path.join(raiz, "prisma/migrations");
const carpetas = readdirSync(dirMigraciones, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
const propias = carpetas.filter((c) => c.endsWith("_series_trm_precios"));
const sql = propias.length === 1 ? readFileSync(path.join(dirMigraciones, propias[0]!, "migration.sql"), "utf8") : "";
const codigo = sql.replace(/--.*$/gm, "");
const funciones = [...codigo.matchAll(/CREATE FUNCTION "([^"]+)"\(\)([\s\S]*?)\$\$;/g)].map((m) => ({ nombre: m[1]!, cuerpo: m[2]! }));
const cuerpo = funciones[0]?.cuerpo ?? "";
const trm = serieDelCatalogo("TRM")!;

describe("migración *_series_trm_precios", () => {
  it("existe una sola, posterior a la última de main (20261209140000) y con la marca 20261221030000", () => {
    expect(propias).toEqual(["20261221030000_series_trm_precios"]);
    expect(propias[0]! > "20261209140000_umbrales_senales_banda_tolerancia").toBe(true);
    // Después de ella solo van la de la referencia del emisor (D-042, INV-SPEC-17) y la de los movimientos esperados (INV-SPEC-18).
    expect(carpetas.slice(carpetas.indexOf(propias[0]!) + 1)).toEqual(["20261221150000_decretos_referencia_emisor", "20261222030000_movimientos_esperados", "20261227230000_comision_dividendo_tipos", "20261227230100_comision_dividendo_check"]);
  });

  it("es aditiva: una función y un disparador; no toca ni revisa filas ni cambia tablas", () => {
    expect(codigo).toMatch(/^\s*SET LOCAL lock_timeout = '5s';/);
    for (const prohibido of [/\bDROP\b/i, /\bRENAME\b/i, /\bTRUNCATE\b/i, /\bALTER\s+(TABLE|COLUMN|TYPE)\b/i, /^\s*(UPDATE|DELETE|INSERT)\b/im, /\bVALIDATE\b/i, /\bGRANT\b/i]) {
      expect(codigo).not.toMatch(prohibido);
    }
    expect(funciones.map((f) => f.nombre)).toEqual(["inv_valor_serie_oficial_rol"]);
    expect([...codigo.matchAll(/CREATE TRIGGER "([^"]+)"([^;]*);/g)].map((m) => `${m[1]}${m[2]!.replace(/\s+/g, " ")}`)).toEqual([
      'valor_serie_oficial_rol BEFORE INSERT OR UPDATE ON "valor_serie_oficial" FOR EACH ROW EXECUTE FUNCTION "inv_valor_serie_oficial_rol"()',
    ]);
  });

  it("la función: SECURITY INVOKER (nunca DEFINER), search_path = pg_catalog, pg_temp, sin salida por GUC, y exime solo al dueño de la tabla", () => {
    expect(codigo).not.toMatch(/SECURITY\s+DEFINER/i);
    expect(codigo).toMatch(/CREATE FUNCTION "inv_valor_serie_oficial_rol"\(\) RETURNS trigger LANGUAGE plpgsql\s+SET search_path = pg_catalog, pg_temp AS \$\$/);
    expect(cuerpo).not.toMatch(/current_setting|set_config|session_user|current_user\s*=/i);
    expect(cuerpo).toMatch(/IF pg_has_role\(\(SELECT c\.relowner FROM pg_catalog\.pg_class c WHERE c\.oid = TG_RELID\), 'USAGE'\) THEN\s+RETURN NEW;\s+END IF;/);
  });

  it("no lee ninguna tabla de public (con el search_path sin public, todo lo que nombra es de pg_catalog o de la fila)", () => {
    expect(cuerpo).not.toMatch(/\bpublic\./);
    expect(cuerpo.match(/(?<!DISTINCT )\bFROM\s+(\S+)/g)).toEqual(["FROM pg_catalog.pg_class"]);
  });

  it("la fuente es la del catálogo para la TRM", () => {
    expect(trm.fuente).toBe("sfc:32sa-8pi3");
    expect(cuerpo).toContain(`NEW."serie" IS DISTINCT FROM '${trm.codigo}'`);
    expect(cuerpo).toContain(`NEW."fuente" IS DISTINCT FROM '${trm.fuente}'`);
    expect([...cuerpo.matchAll(/'(sfc|banrep|dane):[^']*'/g)].map((m) => m[0])).toEqual([`'${trm.fuente}'`]);
  });

  it("la banda del valor es la del catálogo (100 a 50000, incluidos)", () => {
    expect(trm.rango).toEqual({ min: "100", max: "50000" });
    expect(cuerpo).toContain(`NEW."valor" < ${trm.rango.min} OR NEW."valor" > ${trm.rango.max}`);
  });

  it("el largo de la vigencia (hasta − desde ≤ MAX_DIAS_VIGENCIA_TRM − 1) y el adelanto (desde ≤ hoy + ADELANTO_TRM_DIAS) son los del catálogo", () => {
    expect(trm.vigencia).toEqual({ tipo: "TRAMO", maxDias: MAX_DIAS_VIGENCIA_TRM });
    expect(trm.adelantoMaximoDias).toBe(ADELANTO_TRM_DIAS);
    expect(cuerpo).toContain(`NEW."hasta" - NEW."desde" > ${MAX_DIAS_VIGENCIA_TRM - 1}`);
    expect(cuerpo).toContain(`NEW."desde" > hoy + ${ADELANTO_TRM_DIAS}`);
    expect(cuerpo).toMatch(/hoy date := \(\(now\(\) AT TIME ZONE 'UTC'\) - interval '5 hours'\)::date;/);
  });

  it("lo ajeno (otra serie u otra fuente) es insufficient_privilege; lo demás, check_violation; ningún mensaje lleva valores", () => {
    const excepciones = [...cuerpo.matchAll(/RAISE EXCEPTION ('[^']*')\s+USING ERRCODE = '([a-z_]+)';/g)].map((m) => ({ mensaje: m[1]!, codigo: m[2]! }));
    expect(excepciones.length).toBeGreaterThanOrEqual(9);
    expect(cuerpo.match(/RAISE EXCEPTION/g)).toHaveLength(excepciones.length);
    for (const e of excepciones) {
      expect(e.mensaje, e.mensaje).toMatch(/^'valor_serie_oficial: /);
      expect(e.mensaje, e.mensaje).not.toMatch(/%/);
      expect(["check_violation", "insufficient_privilege"], e.mensaje).toContain(e.codigo);
    }
    expect(excepciones.filter((e) => e.codigo === "insufficient_privilege").length).toBeGreaterThanOrEqual(4);
    expect(cuerpo).toMatch(/TG_OP = 'UPDATE'[\s\S]*OLD\."serie" IS DISTINCT FROM '[A-Z_]+'[\s\S]*insufficient_privilege/);
    expect(cuerpo).not.toMatch(/RAISE EXCEPTION[^;]*(NEW|OLD)\./);
  });

  it("la cota inferior de fecha: el INSERT (hasta) y el retiro (hasta de la fila vieja) usan la misma, y es mayor que el margen que la tarea trm vuelve a pedir", () => {
    const alInsertar = /IF NEW\."hasta" < hoy - (\d+) THEN\s+RAISE EXCEPTION ('[^']*')\s+USING ERRCODE = '([a-z_]+)';/.exec(cuerpo);
    const alRetirar = /IF OLD\."hasta" < hoy - (\d+) THEN\s+RAISE EXCEPTION ('[^']*')\s+USING ERRCODE = '([a-z_]+)';/.exec(cuerpo);
    expect(alInsertar, "falta la cota de NEW.hasta").not.toBeNull();
    expect(alRetirar, "falta la cota de OLD.hasta").not.toBeNull();
    const cotaInsertar = Number(alInsertar![1]);
    const cotaRetirar = Number(alRetirar![1]);
    expect(cotaInsertar).toBe(cotaRetirar);
    // Todo lo que la tarea reescribe cae en [hoy − MARGEN_TRM_DIAS, hoy + adelanto]: la cota tiene que ser mayor, o el retiro legítimo del planificador fallaría.
    expect(cotaInsertar).toBeGreaterThan(MARGEN_TRM_DIAS);
    expect(cotaInsertar).toBe(40);
    // Insertar fuera de la cota es check_violation; retirar fuera de la cota es insufficient_privilege; ningún mensaje lleva valores ni fechas.
    expect(alInsertar![3]).toBe("check_violation");
    expect(alRetirar![3]).toBe("insufficient_privilege");
    expect(alRetirar![2]).toBe(`'valor_serie_oficial: inv_precios solo retira vigencias de la TRM de los últimos ${cotaRetirar} días'`);
    // El retiro revisa la cota después de la serie (el de otra serie sigue con su mensaje propio) y antes de dejar pasar el UPDATE.
    expect(cuerpo).toMatch(/OLD\."serie" IS DISTINCT FROM 'TRM'[\s\S]*OLD\."hasta" < hoy - \d+[\s\S]*RETURN NEW;[\s\S]*NEW\."serie" IS DISTINCT FROM/);
  });

  it("dice el riesgo residual, la reversa por código, que el retiro no mira la fuente y que el orden de los disparadores es el del nombre (retiro antes que rol)", () => {
    const cabecera = sql.replace(/\s*--\s*/g, " ");
    expect(cabecera).toMatch(/insertar una TRM falsa dentro de la banda/);
    expect(cabecera).toMatch(/retirar TRM vigentes y dejar días sin vigencia/);
    expect(cabecera).toMatch(/la base no puede cotejar con la SFC/);
    expect(cabecera).toMatch(/valor_serie_oficial_retiro[^.]*antes[^.]*valor_serie_oficial_rol/);
    // Alcance real del riesgo: los últimos 40 días, la banda como filtro de cordura y la hasta falsa que esconde la TRM atrasada.
    expect(cabecera).toMatch(/cualquier TRM de los últimos 40 días/);
    expect(cabecera).toMatch(/[Ll]a banda es un filtro de cordura, no una prueba de verdad/);
    expect(cabecera).toMatch(/hoy \+ 7/);
    expect(cabecera).toMatch(/\b10 días/);
    // El retiro no mira la fuente, a propósito.
    expect(cabecera).toMatch(/retiro NO mira la fuente a propósito/);
    expect(cuerpo).not.toMatch(/OLD\."fuente"/);
    // Reversa por código.
    expect(cabecera).toContain("DROP TRIGGER valor_serie_oficial_rol ON valor_serie_oficial; DROP FUNCTION inv_valor_serie_oficial_rol();");
  });
});
