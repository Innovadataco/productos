// Frente R (R1): el tipo de resumen RECOMENDACION y su tarea en config_ia. M1 (20261128010000_tipo_resumen_recomendacion) trae SOLO
// el ALTER TYPE ... ADD VALUE: en PostgreSQL 16 un valor nuevo de un enum no se usa en la transacción que lo agrega (precedente:
// 20261126200000_tipo_resumen_simulacion). M2 (20261128010100_config_ia_recomendacion) cambia DOS CHECK de config_ia y no toca datos:
//  - config_ia_tareas_chk: RECOMENDACION es opcional (con COALESCE) y LOCAL como SIMULACION (modeloLocal ausente, null o válido; D-033);
//  - config_ia_usa_chk: se quita la exigencia del tope con nube (D-032) y, con la local, RECOMENDACION activa exige su modelo.
// M2 es UNA sola migración «solo local» (fundió la de nube y su reorientación; nunca se aplicó fuera de bases de prueba).
// config_ia_tope_chk (1 a 50) NO se toca. Las migraciones se escriben a mano, nunca con `prisma migrate dev`.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const raiz = fileURLToPath(new URL("../../../../", import.meta.url));
const dirMigraciones = path.join(raiz, "prisma/migrations");
const carpetas = readdirSync(dirMigraciones, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
const M1 = "20261128010000_tipo_resumen_recomendacion";
const M2 = "20261128010100_config_ia_recomendacion";
const leer = (carpeta: string): string => {
  try {
    return readFileSync(path.join(dirMigraciones, carpeta, "migration.sql"), "utf8");
  } catch {
    return "";
  }
};
const sinComentarios = (sql: string): string => sql.replace(/--.*$/gm, "");
const sentencias = (sql: string): string[] => sinComentarios(sql).split(";").map((s) => s.trim()).filter((s) => s !== "");
const SENTENCIA = `ALTER TYPE "TipoResumenIa" ADD VALUE 'RECOMENDACION'`;
const usosDelValor = (sql: string): string[] => sentencias(sql).filter((s) => s !== SENTENCIA && /RECOMENDACION/.test(s) && /TipoResumenIa/.test(s));
const check = (sql: string, nombre: string): string => new RegExp(`ADD CONSTRAINT "${nombre}" CHECK \\(([\\s\\S]*?)\\);\\n`).exec(sinComentarios(sql))?.[1] ?? "";
const simulacion = leer("20261126200100_config_ia_simulacion");

describe("migración *_tipo_resumen_recomendacion (M1)", () => {
  it("existe, es una sola y va después de la última migración de hoy", () => {
    expect(carpetas.filter((c) => c.endsWith("_tipo_resumen_recomendacion"))).toEqual([M1]);
    expect(M1 > "20261127190000_correccion_precio_intradia").toBe(true);
  });

  it("trae SOLO el ADD VALUE, sin transacción propia ni otra sentencia, y no usa el valor nuevo", () => {
    const sql = leer(M1);
    expect(sentencias(sql)).toEqual([SENTENCIA]);
    expect(sinComentarios(sql)).not.toMatch(/\b(BEGIN|COMMIT|START\s+TRANSACTION)\b/i);
    expect(usosDelValor(sql)).toEqual([]);
  });

  it("control positivo del detector: una migración que sí usa el valor se marca", () => {
    const mala = `${SENTENCIA};\nUPDATE "resumen_ia" SET "tipo" = 'RECOMENDACION'::"TipoResumenIa" WHERE false;`;
    expect(usosDelValor(mala)).toHaveLength(1);
    expect(sentencias(mala)).not.toEqual([SENTENCIA]);
  });
});

describe("migración *_config_ia_recomendacion (M2, solo local)", () => {
  const sql = leer(M2);
  const tareas = check(sql, "config_ia_tareas_chk");
  const usa = check(sql, "config_ia_usa_chk");
  const colaDe = (chk: string, tarea: string): string => chk.slice(chk.indexOf(`NOT ("tareas" ? '${tarea}')`));

  it("es una sola, va después de M1, no hay otra de reorientación y solo suelta y recrea dos CHECK de config_ia, con lock_timeout y sin tocar datos", () => {
    expect(carpetas.filter((c) => c.endsWith("_config_ia_recomendacion"))).toEqual([M2]);
    expect(carpetas.filter((c) => c.includes("recomendacion_local"))).toEqual([]);
    expect(M2 > M1).toBe(true);
    expect(sinComentarios(sql)).toMatch(/^\s*SET LOCAL lock_timeout = '5s';/);
    expect([...sinComentarios(sql).matchAll(/ALTER TABLE "([a-z_]+)"/g)].map((m) => m[1]).every((t) => t === "config_ia")).toBe(true);
    expect([...sinComentarios(sql).matchAll(/DROP CONSTRAINT "(\w+)"/g)].map((m) => m[1]).sort()).toEqual(["config_ia_tareas_chk", "config_ia_usa_chk"]);
    expect([...sinComentarios(sql).matchAll(/ADD CONSTRAINT "(\w+)"/g)].map((m) => m[1]).sort()).toEqual(["config_ia_tareas_chk", "config_ia_usa_chk"]);
    expect(sinComentarios(sql)).not.toMatch(/DROP\s+(TABLE|COLUMN|INDEX|TRIGGER|FUNCTION)|\b(CREATE|UPDATE|DELETE|INSERT|ALTER\s+TYPE)\b/i);
    expect(sinComentarios(sql)).not.toMatch(/config_ia_tope_chk|TipoResumenIa|topeMensualUsd/);
  });

  it("tareas: RECOMENDACION opcional (fuera del ?&), con COALESCE y con la MISMA forma que SIMULACION (null, ausente o un modelo válido)", () => {
    expect(tareas).not.toBe("");
    expect(tareas).toContain(`("tareas" - ARRAY['DIARIO', 'REGLAS', 'ESCENARIOS', 'SIMULACION', 'RECOMENDACION']) = '{}'::jsonb`);
    expect(tareas).toContain(`"tareas" ?& ARRAY['DIARIO', 'REGLAS', 'ESCENARIOS'] AND`);
    const sim = colaDe(check(simulacion, "config_ia_tareas_chk"), "SIMULACION");
    expect(sim).not.toBe("");
    expect(colaDe(tareas, "RECOMENDACION")).toBe(sim.replace(/SIMULACION/g, "RECOMENDACION").replace(/\)$/, "") + ")");
    expect(colaDe(tareas, "RECOMENDACION")).toMatch(/->>'modeloLocal'\) ~ '\^\[a-z0-9\]/);
  });

  it("tareas: las cuatro anteriores no cambian (idénticas a las de la migración de SIMULACION)", () => {
    const vieja = check(simulacion, "config_ia_tareas_chk");
    expect(vieja).not.toBe("");
    const nueva = tareas.replace(", 'RECOMENDACION']", "]");
    expect(nueva.slice(0, nueva.indexOf(` AND (NOT ("tareas" ? 'RECOMENDACION')`))).toBe(vieja);
  });

  it("usa: sin el tope y, con la local, RECOMENDACION activa exige su modelo (con COALESCE, como SIMULACION); lo demás, idéntico a hoy", () => {
    const vieja = check(simulacion, "config_ia_usa_chk");
    expect(vieja).toContain(`"topeMensualUsd" IS NOT NULL`);
    expect(usa).not.toBe("");
    expect(usa).not.toMatch(/topeMensualUsd/);
    const clausulaSim = `NOT (COALESCE((("tareas"->'SIMULACION')->'activo' = 'true'::jsonb), false) AND jsonb_typeof(("tareas"->'SIMULACION')->'modeloLocal') IS DISTINCT FROM 'string')`;
    const clausulaRec = clausulaSim.replace(/SIMULACION/g, "RECOMENDACION");
    expect(usa).toContain(clausulaRec);
    expect(usa.replace(` AND ${clausulaRec}`, "")).toBe(vieja.replace(` AND ("modo" NOT IN ('nube', 'local-luego-nube') OR "topeMensualUsd" IS NOT NULL)`, ""));
  });
});
