// HOJA-SEC BAJO · un solo `parametrosEspecie()`: los parámetros de la proyección de UNA especie (los fijos de PARAMETROS_ESPECIE más
// las trayectorias y la semilla de la pantalla), validados. La hoja de vida no arma su propia copia. Inventado.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { SEMILLA_PANTALLA, TRAYECTORIAS_PANTALLA } from "@/app/proyecciones/controles";
import { parametrosEspecie } from "@/operar/practico/parametros-especie";
import { PARAMETROS_ESPECIE } from "@/operar/practico/proyeccion";
import { validarParametros } from "@/proyecciones/parametros";

const SRC = join(process.cwd(), "src");
const fuentes = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
  const ruta = join(dir, n);
  return statSync(ruta).isDirectory() ? fuentes(ruta) : /\.(ts|tsx)$/.test(n) ? [ruta] : [];
});
/** La copia: ensamblar los parámetros a mano con los fijos de la especie y las constantes de la pantalla. */
export const ARMA_LOS_PARAMETROS = (t: string): boolean => /\.\.\.PARAMETROS_ESPECIE\s*,\s*trayectorias/.test(t);

describe("parametrosEspecie", () => {
  it("son los de la especie con las trayectorias y la semilla de la pantalla, ya validados", () => {
    const r = parametrosEspecie();
    expect(r).toEqual(validarParametros({ ...PARAMETROS_ESPECIE, trayectorias: TRAYECTORIAS_PANTALLA, semilla: SEMILLA_PANTALLA }));
    if (!r.ok) throw new Error("debía ser válido");
    expect([r.valor.horizonteMeses, r.valor.aportePeriodico, r.valor.trayectorias, r.valor.semilla]).toEqual([12, 0, TRAYECTORIAS_PANTALLA, SEMILLA_PANTALLA]);
  });

  it("cada llamada da lo mismo (determinista)", () => {
    expect(parametrosEspecie()).toEqual(parametrosEspecie());
  });
});

describe("la copia de los parámetros vive en un solo lugar", () => {
  it("el detector muerde", () => {
    expect(ARMA_LOS_PARAMETROS("validarParametros({ ...PARAMETROS_ESPECIE, trayectorias: T, semilla: S })")).toBe(true);
    expect(ARMA_LOS_PARAMETROS("const p = parametrosEspecie();")).toBe(false);
  });

  it("la hoja de vida usa parametrosEspecie y no arma los suyos", () => {
    const t = readFileSync(join(SRC, "operar", "hoja", "proyeccion.ts"), "utf8");
    expect(t).toMatch(/\bparametrosEspecie\s*\(/);
    expect(ARMA_LOS_PARAMETROS(t)).toBe(false);
  });

  // Las dos copias de /operar (analisis.ts y la de la corrida única de escenarios) siguen como estaban: tocarlas no es aditivo (otro frente trabaja
  // /operar). E3b (b) · B3 movió la segunda de `pantalla/simular-servidor.ts` a `senales-servidor/corrida-escenarios.ts` (un solo motor por simulación; B4 corrige aquí la ruta que B3 dejó vieja).
  // Esta lista solo puede ENCOGER: una copia nueva, o la de la hoja, rompe la prueba.
  it("fuera de parametros-especie.ts solo quedan las copias conocidas de /operar", () => {
    const copias = fuentes(SRC).filter((f) => !f.endsWith("parametros-especie.ts") && ARMA_LOS_PARAMETROS(readFileSync(f, "utf8"))).map((f) => relative(SRC, f)).sort();
    expect(copias).toEqual([join("operar", "pantalla", "analisis.ts"), join("operar", "senales-servidor", "corrida-escenarios.ts")]);
  });
});
