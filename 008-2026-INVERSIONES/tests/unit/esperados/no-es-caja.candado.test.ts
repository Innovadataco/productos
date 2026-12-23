// INV-SPEC-18 · F1 · candado: un esperado NO es caja. Nada de lo que suma o concilia dinero lee la tabla de esperados ni importa src/esperados:
// src/conciliacion/**, src/tablero/**, src/proyecciones/**, src/dividendos/{pagado,proyeccion,rentabilidad}.ts, src/ia/** y src/operar/senales/**
// no importan `src/esperados` ni nombran `movimientoEsperado` / `movimiento_esperado` (el acceso Prisma ni la tabla). Con control positivo y con la MUTACIÓN
// pedida: tocar `cajaAlCorte` para sumar esperados lo hace fallar. Las pruebas de cifras iguales con y sin esperados: tests/integracion/esperados-no-cambia-cifras.test.ts.
import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { SRC, archivosDe, deSrc, especificadores, resolverEspecificador, sinComentarios } from "./apoyo-imports";

const ZONAS_DIR = ["conciliacion", "tablero", "proyecciones", "ia", join("operar", "senales")];
const ZONAS_ARCHIVO = ["pagado", "proyeccion", "rentabilidad"].map((n) => join("dividendos", `${n}.ts`));

const zona = (): string[] => [...ZONAS_DIR.flatMap((d) => archivosDe(join(SRC, d))), ...ZONAS_ARCHIVO.map((r) => join(SRC, r))];
const NOMBRA_ESPERADOS = /\bmovimientoEsperado\b|\bmovimiento_esperado\b|\bparametroEsperadosVersion\b|\bparametro_esperados_version\b/;

/** Lo que un archivo de la zona hace con los esperados: importar el módulo o nombrar su tabla. */
export function violacionesDeCaja(archivo: string, texto: string): string[] {
  const importa = especificadores(texto).filter((e) => {
    const base = resolverEspecificador(e, archivo);
    return base !== null && (deSrc(`${base}.ts`) === "esperados" || deSrc(`${base}.ts`).startsWith("esperados/"));
  });
  return [...importa.map((e) => `importa ${e}`), ...(NOMBRA_ESPERADOS.test(sinComentarios(texto)) ? ["nombra la tabla de esperados"] : [])];
}

describe("el árbol real: nada de lo que suma o concilia dinero toca los esperados", () => {
  it("la zona existe y no está vacía (conciliación, tablero, proyecciones, ia, señales y los tres cálculos de dividendos)", () => {
    const rel = zona().map((f) => relative(SRC, f));
    for (const esperado of ["conciliacion/esperado.ts", "tablero/datos.ts", "dividendos/pagado.ts", "dividendos/proyeccion.ts", "dividendos/rentabilidad.ts"]) expect(rel, esperado).toContain(esperado);
    expect(rel.some((r) => r.startsWith("ia/"))).toBe(true);
    expect(rel.some((r) => r.startsWith(join("operar", "senales")))).toBe(true);
    expect(rel.some((r) => r.startsWith("proyecciones/"))).toBe(true);
  });

  it("ningún archivo de la zona importa src/esperados ni nombra movimientoEsperado / movimiento_esperado", () => {
    expect(zona().flatMap((f) => violacionesDeCaja(f, readFileSync(f, "utf8")).map((v) => `${relative(SRC, f)}: ${v}`))).toEqual([]);
  });
});

describe("control positivo y mutación", () => {
  const DESDE = join(SRC, "conciliacion", "esperado.ts");

  it("importar src/esperados (alias, relativo o dinámico) se detecta; también el módulo hermano `./esperados/x`", () => {
    for (const imp of ['import { c } from "@/esperados/calculo";', 'import { c } from "../esperados/calculo";', 'const m = await import("../esperados/planificar");', "const m = require('@/esperados/tipos');"]) {
      expect(violacionesDeCaja(DESDE, imp), imp).not.toEqual([]);
    }
    expect(violacionesDeCaja(join(SRC, "tablero", "datos.ts"), 'import { x } from "./esperados/tipos";'), "tablero/esperados no es src/esperados").toEqual([]);
  });

  it("nombrar la tabla o el acceso Prisma se detecta; un comentario no", () => {
    for (const uso of ["db.movimientoEsperado.aggregate({})", "SELECT sum(\"netoCop\") FROM movimiento_esperado", "tx.parametroEsperadosVersion.findFirst()"]) {
      expect(violacionesDeCaja(DESDE, `const a = ${uso};`), uso).not.toEqual([]);
    }
    expect(violacionesDeCaja(DESDE, "// jamás movimiento_esperado: un esperado no es caja\nexport const A = 1;")).toEqual([]);
  });

  it("MUTACIÓN: tocar cajaAlCorte para que sume los esperados lo pone en rojo", () => {
    const original = readFileSync(DESDE, "utf8");
    expect(original).toContain("export async function cajaAlCorte");
    expect(violacionesDeCaja(DESDE, original), "el original está limpio").toEqual([]);
    // La mutación: cajaAlCorte suma el neto de los esperados vigentes al efectivo fijo.
    const mutado = original
      .replace('import', 'import { netoEsperadoAl } from "../esperados/calculo";\nimport')
      .replace("const [caja, dividendos, ajustes, conAporte] = await Promise.all([", "const esperados = await db.movimientoEsperado.aggregate({ where: { reemplazadoEn: null, fechaPago: { lte: corte } }, _sum: { netoCop: true } });\n  const [caja, dividendos, ajustes, conAporte] = await Promise.all([");
    expect(mutado).not.toBe(original);
    expect(violacionesDeCaja(DESDE, mutado).sort()).toEqual(["importa ../esperados/calculo", "nombra la tabla de esperados"].sort());
  });

  it("MUTACIÓN: sumar esperados al tablero, a la proyección de dividendos o a una señal también se detecta", () => {
    for (const [archivo, texto] of [
      [join(SRC, "tablero", "datos.ts"), 'import { x } from "../esperados/tipos";'],
      [join(SRC, "dividendos", "pagado.ts"), "const n = await db.movimientoEsperado.count();"],
      [join(SRC, "operar", "senales", "dividendo.ts"), 'import { y } from "@/esperados/huella";'],
      [join(SRC, "ia", "paquete.ts"), "const t = 'FROM movimiento_esperado';"],
    ] as const) {
      expect(violacionesDeCaja(archivo, texto), archivo).not.toEqual([]);
    }
  });
});
