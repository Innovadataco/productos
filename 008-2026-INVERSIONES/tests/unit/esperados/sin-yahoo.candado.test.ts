// INV-SPEC-18 · F1 · candado: los esperados salen de los decretos, NUNCA de Yahoo (Yahoo reescala toda la serie, PR #1157).
//  (i)   ningún archivo de src/esperados/** nombra dividendoYahoo / dividendo_yahoo / FilaYahoo ni importa dividendos/leer, dividendos/controles ni dividendos/captura;
//  (ii)  el cierre transitivo de imports de src/esperados/** (alias `@/` y relativos; el método del candado leer-dueno) NO contiene dividendos/leer,
//        dividendos/controles, dividendos/captura/**, operar/hoja/leer ni app/dividendos/**;
//  (iii) ningún archivo del cierre usa el acceso Prisma `.dividendoYahoo` ni la tabla dividendo_yahoo; la ÚNICA tolerancia nombrada es la declaración del TIPO
//        `FilaYahoo` en src/dividendos/tipos.ts (alcanzada por `type Dia`).
// Con CONTROL POSITIVO: fuentes inventadas que sí importan dividendos/leer (directo, transitivo, relativo, dinámico) hacen fallar cada chequeo.
// calculo.ts debe reutilizar tenenciaAntesDeLaEx (plan/tenencia), y el cierre no debe quedar vacío.
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SRC, archivosDe, cierreDe, deSrc, especificadores, lectorDeDisco, lectorEnMemoria, resolverEspecificador, sinComentarios } from "./apoyo-imports";

const ESPERADOS = join(SRC, "esperados");
const PROHIBIDOS_EN_CIERRE = (d: string): boolean =>
  ["dividendos/leer", "dividendos/controles", "operar/hoja/leer"].includes(d) || d.startsWith("dividendos/captura") || d.startsWith("app/dividendos");
const PROHIBIDOS_DIRECTOS = (d: string): boolean => ["dividendos/leer", "dividendos/controles"].includes(d) || d.startsWith("dividendos/captura");

/** La única tolerancia: el tipo FilaYahoo declarado en dividendos/tipos.ts, que `type Dia` arrastra al cierre. */
const TOLERANCIA_FILA_YAHOO = "dividendos/tipos";
const NOMBRA_YAHOO = /dividendoyahoo|dividendo_yahoo|filayahoo/i;
const ACCEDE_A_YAHOO = /\.\s*dividendoYahoo\b|\[\s*["'`]dividendoYahoo["'`]\s*\]|\bdividendo_yahoo\b/;

/** (i) lo que un archivo de src/esperados/ nombra o importa de Yahoo. */
export function violacionesDirectas(archivo: string, texto: string): string[] {
  const t = sinComentarios(texto);
  const imports = especificadores(texto).flatMap((e) => {
    const base = e.startsWith("@/") ? e.slice(2) : e.startsWith(".") ? deSrc(new URL(e, `file://${archivo}`).pathname) : e;
    return PROHIBIDOS_DIRECTOS(base.replace(/\.(?:tsx?)$/, "")) ? [`importa ${e}`] : [];
  });
  return [...(NOMBRA_YAHOO.test(t) ? ["nombra dividendoYahoo / dividendo_yahoo / FilaYahoo"] : []), ...imports];
}

/** (ii) lo prohibido que el cierre alcanza, por archivo. */
export const prohibidosEnElCierre = (cierre: ReadonlyMap<string, string>): string[] => [...cierre.keys()].map(deSrc).filter(PROHIBIDOS_EN_CIERRE);

/** (iii) los archivos del cierre que usan Yahoo, salvo la declaración tolerada. */
export function usosDeYahooEnElCierre(cierre: ReadonlyMap<string, string>): string[] {
  return [...cierre].flatMap(([ruta, texto]) => {
    const t = sinComentarios(texto);
    const d = deSrc(ruta);
    const acceso = ACCEDE_A_YAHOO.test(t) ? [`${d}: accede a dividendoYahoo / dividendo_yahoo`] : [];
    const nombres = [...t.matchAll(/\bFilaYahoo\b/g)];
    const soloLaDeclaracion = d === TOLERANCIA_FILA_YAHOO && nombres.length === [...t.matchAll(/\bexport\s+interface\s+FilaYahoo\b/g)].length;
    return [...acceso, ...(nombres.length > 0 && !soloLaDeclaracion ? [`${d}: usa FilaYahoo fuera de su declaración tolerada`] : [])];
  });
}

const reales = archivosDe(ESPERADOS);
const cierreReal = cierreDe(reales, lectorDeDisco);

describe("el árbol real de src/esperados", () => {
  it("(no vacío) el módulo existe con sus archivos y su cierre alcanza cruce.ts", () => {
    const nombres = reales.map((f) => deSrc(f)).sort();
    for (const m of ["calculo", "retencion", "trm", "planificar", "huella", "tipos"]) expect(nombres).toContain(`esperados/${m}`);
    expect([...cierreReal.keys()].map(deSrc)).toContain("datos-oficiales/decretos/cruce");
  });

  it("calculo.ts REUTILIZA tenenciaAntesDeLaEx de plan/tenencia (incluye los lotes de ESCISION vía movimientosDeEspecies): la importa como valor y la usa", () => {
    const ruta = join(ESPERADOS, "calculo.ts");
    const texto = sinComentarios(lectorDeDisco(ruta) ?? "");
    expect(especificadores(texto).map((e) => resolverEspecificador(e, ruta)).map((b) => (b === null ? null : deSrc(`${b}.ts`)))).toContain("plan/tenencia");
    expect(texto).toMatch(/import\s*\{[^}]*\btenenciaAntesDeLaEx\b[^}]*\}\s*from/);
    expect(texto).toMatch(/\btenenciaAntesDeLaEx\s*\(/);
  });

  it("(i) ningún archivo de src/esperados nombra Yahoo ni importa su lectura, sus controles o su captura", () => {
    expect(reales.flatMap((f) => violacionesDirectas(f, lectorDeDisco(f)!).map((v) => `${deSrc(f)}: ${v}`))).toEqual([]);
  });

  it("(ii) el cierre de imports no contiene dividendos/leer, controles, captura, operar/hoja/leer ni app/dividendos", () => {
    expect(prohibidosEnElCierre(cierreReal)).toEqual([]);
  });

  it("(iii) ningún archivo del cierre usa .dividendoYahoo ni dividendo_yahoo; FilaYahoo solo como su declaración en dividendos/tipos", () => {
    expect(usosDeYahooEnElCierre(cierreReal)).toEqual([]);
  });
});

describe("control positivo: las fuentes inventadas hacen fallar cada chequeo", () => {
  const f = (r: string) => join(SRC, r);
  const mem = (entradas: Record<string, string>) => lectorEnMemoria(new Map(Object.entries(entradas).map(([k, v]) => [f(k), v])));

  it("(i) nombrar dividendoYahoo, dividendo_yahoo o FilaYahoo, o importar dividendos/leer, controles o captura, se detecta", () => {
    for (const nombre of ["db.dividendoYahoo.findMany()", "FROM dividendo_yahoo", "const x: FilaYahoo[] = [];"]) expect(violacionesDirectas(f("esperados/x.ts"), `const a = ${nombre};`), nombre).not.toEqual([]);
    for (const imp of ['import { leer } from "@/dividendos/leer";', 'import { c } from "../dividendos/controles";', 'import { y } from "@/dividendos/captura/yahoo-div";', 'const m = await import("../dividendos/leer");']) {
      expect(violacionesDirectas(f("esperados/x.ts"), imp), imp).not.toEqual([]);
    }
  });

  it("(i) un comentario que dice «no usa dividendo_yahoo» no cuenta", () => {
    expect(violacionesDirectas(f("esperados/x.ts"), "// jamás dividendoYahoo ni FilaYahoo\nexport const A = 1;")).toEqual([]);
  });

  it("(ii) un archivo que importa dividendos/leer mete ese módulo al cierre: directo, relativo, dinámico o por un intermedio", () => {
    const casos: Record<string, Record<string, string>> = {
      directo: { "esperados/x.ts": 'import { l } from "@/dividendos/leer";', "dividendos/leer.ts": "export const l = 1;" },
      relativo: { "esperados/x.ts": 'import { l } from "../dividendos/leer";', "dividendos/leer.ts": "export const l = 1;" },
      dinamico: { "esperados/x.ts": 'const m = await import("@/dividendos/leer");', "dividendos/leer.ts": "export const l = 1;" },
      transitivo: { "esperados/x.ts": 'import { t } from "../plan/tenencia";', "plan/tenencia.ts": 'import { c } from "../dividendos/controles";', "dividendos/controles.ts": "export const c = 1;" },
      hoja: { "esperados/x.ts": 'import { h } from "@/operar/hoja/leer";', "operar/hoja/leer.ts": "export const h = 1;" },
      pantalla: { "esperados/x.ts": 'import { p } from "@/app/dividendos/datos";', "app/dividendos/datos.ts": "export const p = 1;" },
      captura: { "esperados/x.ts": 'import { y } from "@/dividendos/captura/yahoo-div";', "dividendos/captura/yahoo-div.ts": "export const y = 1;" },
    };
    for (const [caso, fuentes] of Object.entries(casos)) {
      expect(prohibidosEnElCierre(cierreDe([f("esperados/x.ts")], mem(fuentes))), caso).not.toEqual([]);
    }
  });

  it("(ii) negativo: un cierre que solo alcanza plan/tenencia y cruce no dispara nada", () => {
    const l = mem({ "esperados/x.ts": 'import { t } from "../plan/tenencia";\nimport { c } from "@/datos-oficiales/decretos/cruce";', "plan/tenencia.ts": "export const t = 1;", "datos-oficiales/decretos/cruce.ts": 'import { t } from "../../plan/tenencia";' });
    const cierre = cierreDe([f("esperados/x.ts")], l);
    expect([...cierre.keys()].map(deSrc).sort()).toEqual(["datos-oficiales/decretos/cruce", "esperados/x", "plan/tenencia"]);
    expect(prohibidosEnElCierre(cierre)).toEqual([]);
  });

  it("(iii) el acceso .dividendoYahoo o la tabla dividendo_yahoo en cualquier archivo del cierre se detecta", () => {
    for (const uso of ["tx.dividendoYahoo.findMany({})", 'tx["dividendoYahoo"].count()', "await tx.$queryRaw`SELECT 1 FROM dividendo_yahoo`"]) {
      const cierre = cierreDe([f("esperados/x.ts")], mem({ "esperados/x.ts": 'import { a } from "../plan/tenencia";', "plan/tenencia.ts": `export const a = ${uso};` }));
      expect(usosDeYahooEnElCierre(cierre), uso).not.toEqual([]);
    }
  });

  it("(iii) FilaYahoo declarada en dividendos/tipos.ts es la única tolerancia: en otro archivo, o usada además de declarada, falla", () => {
    const tolerada = mem({ "esperados/x.ts": 'import type { Dia } from "../dividendos/tipos";', "dividendos/tipos.ts": "export type Dia = string;\nexport interface FilaYahoo { readonly v: string }" });
    expect(usosDeYahooEnElCierre(cierreDe([f("esperados/x.ts")], tolerada))).toEqual([]);
    const otroArchivo = mem({ "esperados/x.ts": 'import type { Dia } from "../dividendos/otro";', "dividendos/otro.ts": "export interface FilaYahoo { readonly v: string }" });
    expect(usosDeYahooEnElCierre(cierreDe([f("esperados/x.ts")], otroArchivo))).not.toEqual([]);
    const usada = mem({ "esperados/x.ts": 'import type { Dia } from "../dividendos/tipos";', "dividendos/tipos.ts": "export interface FilaYahoo { readonly v: string }\nexport const y: FilaYahoo[] = [];" });
    expect(usosDeYahooEnElCierre(cierreDe([f("esperados/x.ts")], usada))).not.toEqual([]);
  });

  it("el cierre cuenta las comillas simples y de plantilla, y require", () => {
    for (const imp of ["import { l } from '@/dividendos/leer';", "const m = require(`@/dividendos/leer`);"]) {
      expect(prohibidosEnElCierre(cierreDe([f("esperados/x.ts")], mem({ "esperados/x.ts": imp, "dividendos/leer.ts": "export const l = 1;" }))), imp).not.toEqual([]);
    }
  });
});
