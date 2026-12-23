// INV-SPEC-18 · F4 · candado nuevo de lo que llega a la pantalla: un movimiento esperado se muestra SOLO unido a su decreto vigente y NUNCA suma a un total.
//  (a) ningún archivo de src/app/** ni de src/operar/** importa `@/esperados/leer` ni nombra `movimientoEsperado` / `movimiento_esperado`: el único camino
//      a la pantalla es `leerEsperadosUnidos` de `@/esperados/unidos` (que ya une y descarta lo incoherente);
//  (b) en src/app/dividendos/page.tsx la llamada `datosEsperados(` va DESPUÉS de `await exigirDueno()`, y en src/app/operar/hoja/cargar.ts `esperadosDeLaHoja(`
//      va DESPUÉS de `datosDeHoja(` (que exige al dueño). Hoy esas llamadas no existen: la regla pasa vacía y falla si aparecen en mal orden;
//  (c) src/app/dividendos/serializar-esperados.ts y Esperados.tsx (si existen) no importan dividendos/leer, controles ni captura y no nombran Yahoo;
//  (d) Proyeccion.tsx, Panel.tsx y serializar.ts de src/app/dividendos, y src/operar/hoja/dividendos.ts y renglones.ts, no importan nada de src/esperados:
//      un esperado no suma a ningún total de la pantalla. Esta regla pasa hoy.
// Cada regla con CONTROL POSITIVO sobre texto armado a mano. Los comentarios no cuentan (una mención en un comentario no es un uso).
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SRC, archivosDe, deSrc, especificadores, lectorDeDisco, resolverEspecificador, sinComentarios } from "./apoyo-imports";

const APP = join(SRC, "app");
const OPERAR = join(SRC, "operar");
const APP_DIVIDENDOS = join(APP, "dividendos");
const HOJA_OPERAR = join(OPERAR, "hoja");

// ───────────── Las reglas (puras, sobre texto) ─────────────

/** Los especificadores de `texto` (escrito en `archivo`) que apuntan a `destino` o a algo dentro de él (carpeta). `destino` es una ruta absoluta de src sin extensión. */
function importaDe(texto: string, archivo: string, destino: string): string[] {
  return especificadores(texto).filter((e) => {
    const base = resolverEspecificador(e, archivo);
    return base !== null && (base === destino || base.startsWith(`${destino}/`));
  });
}

const NOMBRA_LA_TABLA = /movimiento_?esperado/i;

/** (a) lo que un archivo de la pantalla no puede hacer: leer la tabla de esperados directo. */
export function violacionesDeLecturaDirecta(texto: string, archivo: string): string[] {
  return [
    ...importaDe(texto, archivo, join(SRC, "esperados", "leer")).map((e) => `importa ${e}`),
    ...(NOMBRA_LA_TABLA.test(sinComentarios(texto)) ? ["nombra movimientoEsperado / movimiento_esperado"] : []),
  ];
}

/** (b) `llamada` (regex) no puede aparecer antes de `previa` (regex), ni sin ella. Sin la llamada, no hay nada que decir. Comentarios fuera. */
export function violacionesDeOrden(texto: string, llamada: RegExp, previa: RegExp): string[] {
  const t = sinComentarios(texto);
  const iLlamada = t.search(llamada);
  if (iLlamada < 0) return [];
  const iPrevia = t.search(previa);
  if (iPrevia < 0) return ["la llamada no tiene antes lo que debe exigir"];
  return iLlamada < iPrevia ? ["la llamada va ANTES de lo que debe exigir"] : [];
}

const LLAMADA_DATOS_ESPERADOS = /\bdatosEsperados\s*\(/;
const EXIGE_DUENO = /await\s+exigirDueno\s*\(\s*\)/;
const LLAMADA_ESPERADOS_DE_LA_HOJA = /\besperadosDeLaHoja\s*\(/;
const DATOS_DE_HOJA = /\bdatosDeHoja\s*\(/;

/** (c) la serialización y la vista de los esperados no tocan Yahoo ni lo que lee o captura de Yahoo. */
export function violacionesDeYahoo(texto: string, archivo: string): string[] {
  const t = sinComentarios(texto);
  return [
    ...["dividendos/leer", "dividendos/controles", "dividendos/captura"].flatMap((d) => importaDe(texto, archivo, join(SRC, d)).map((e) => `importa ${e}`)),
    ...(/yahoo/i.test(t) ? ["nombra Yahoo"] : []),
  ];
}

/** (d) nada de src/esperados en lo que arma los totales. */
export const importaEsperados = (texto: string, archivo: string): string[] => importaDe(texto, archivo, join(SRC, "esperados"));

// ───────────── El árbol real ─────────────

const deLaPantalla = [...archivosDe(APP), ...archivosDe(OPERAR)];

describe("(a) el único camino a la pantalla es leerEsperadosUnidos: nadie lee la tabla ni importa esperados/leer", () => {
  it("el árbol de la pantalla no está vacío (la regla no pasa por falta de archivos)", () => {
    expect(deLaPantalla.length).toBeGreaterThan(100);
    expect(deLaPantalla.map(deSrc)).toContain("app/dividendos/page");
  });

  it("ningún archivo de src/app ni de src/operar importa @/esperados/leer ni nombra movimientoEsperado / movimiento_esperado", () => {
    expect(deLaPantalla.flatMap((f) => violacionesDeLecturaDirecta(lectorDeDisco(f)!, f).map((v) => `${deSrc(f)}: ${v}`))).toEqual([]);
  });
});

describe("(b) el orden de las lecturas: primero el dueño, después los esperados", () => {
  const PAGINA = join(APP_DIVIDENDOS, "page.tsx");
  const CARGAR = join(APP, "operar", "hoja", "cargar.ts");

  it("los dos archivos existen y exigen al dueño antes de lo que ya leen (la regla no pasa por falta de archivo)", () => {
    expect(existsSync(PAGINA)).toBe(true);
    expect(existsSync(CARGAR)).toBe(true);
    expect(sinComentarios(lectorDeDisco(PAGINA)!)).toMatch(EXIGE_DUENO);
    expect(sinComentarios(lectorDeDisco(CARGAR)!)).toMatch(DATOS_DE_HOJA);
  });

  it("en page.tsx, datosEsperados( va después de await exigirDueno() (hoy no se llama: pasa vacía)", () => {
    expect(violacionesDeOrden(lectorDeDisco(PAGINA)!, LLAMADA_DATOS_ESPERADOS, EXIGE_DUENO)).toEqual([]);
  });

  it("en cargar.ts, esperadosDeLaHoja( va después de datosDeHoja( (hoy no se llama: pasa vacía)", () => {
    expect(violacionesDeOrden(lectorDeDisco(CARGAR)!, LLAMADA_ESPERADOS_DE_LA_HOJA, DATOS_DE_HOJA)).toEqual([]);
  });
});

describe("(c) la serialización y la vista de los esperados no tocan Yahoo", () => {
  const archivos = ["serializar-esperados.ts", "Esperados.tsx"].map((n) => join(APP_DIVIDENDOS, n)).filter((f) => existsSync(f));

  it("serializar-esperados.ts y Esperados.tsx (los que existan) no importan dividendos/leer, controles ni captura y no nombran Yahoo", () => {
    expect(archivos.flatMap((f) => violacionesDeYahoo(lectorDeDisco(f)!, f).map((v) => `${deSrc(f)}: ${v}`))).toEqual([]);
  });
});

describe("(d) un esperado no suma a ningún total: lo que arma los totales no importa src/esperados", () => {
  const TOTALES = [
    ...["Proyeccion.tsx", "Panel.tsx", "serializar.ts"].map((n) => join(APP_DIVIDENDOS, n)),
    ...["dividendos.ts", "renglones.ts"].map((n) => join(HOJA_OPERAR, n)),
  ];

  it("los cinco archivos existen (la regla no pasa por falta de archivo)", () => {
    expect(TOTALES.map((f) => existsSync(f))).toEqual([true, true, true, true, true]);
  });

  it("ninguno importa nada de src/esperados", () => {
    expect(TOTALES.flatMap((f) => importaEsperados(lectorDeDisco(f)!, f).map((e) => `${deSrc(f)}: importa ${e}`))).toEqual([]);
  });
});

// ───────────── Controles positivos y negativos sobre texto armado a mano ─────────────

describe("control (a): lectura directa de la tabla", () => {
  const EN_APP = join(APP, "dividendos", "datos.ts");
  const EN_OPERAR = join(OPERAR, "hoja", "plan.ts");

  it.each([
    ["alias", 'import { leerEsperados } from "@/esperados/leer";'],
    ["alias con comillas simples", "import { leerEsperados } from '@/esperados/leer';"],
    ["import type", 'import type { LectorEsperados } from "@/esperados/leer";'],
    ["dinámico", 'const m = await import("@/esperados/leer");'],
    ["require", 'const m = require("@/esperados/leer");'],
    ["con extensión", 'import { leerEsperados } from "@/esperados/leer.ts";'],
    ["comillas de plantilla", "const m = await import(`@/esperados/leer`);"],
  ])("importar @/esperados/leer (%s) en src/app se detecta", (_n, texto) => {
    expect(violacionesDeLecturaDirecta(texto, EN_APP)).not.toEqual([]);
  });

  it("la ruta relativa que llega a esperados/leer también se detecta, desde src/app y desde src/operar", () => {
    expect(violacionesDeLecturaDirecta('import { x } from "../../esperados/leer";', EN_APP)).not.toEqual([]);
    expect(violacionesDeLecturaDirecta('import { x } from "../../esperados/leer";', EN_OPERAR)).not.toEqual([]);
  });

  it.each([
    "const filas = await db.movimientoEsperado.findMany({});",
    "SELECT * FROM movimiento_esperado",
    "type F = Prisma.MovimientoEsperadoGetPayload<{}>;",
  ])("nombrar la tabla («%s») se detecta", (texto) => {
    expect(violacionesDeLecturaDirecta(texto, EN_APP)).not.toEqual([]);
  });

  it("el camino permitido, @/esperados/unidos, y otras rutas de esperados que no son la lectura, no disparan nada", () => {
    expect(violacionesDeLecturaDirecta('import { leerEsperadosUnidos } from "@/esperados/unidos";', EN_APP)).toEqual([]);
    expect(violacionesDeLecturaDirecta('import { TIPO_ESPERADO } from "@/esperados/tipos";', EN_APP)).toEqual([]);
    expect(violacionesDeLecturaDirecta('import { x } from "./leer";', EN_APP)).toEqual([]);
    expect(violacionesDeLecturaDirecta('import { leer } from "@/dividendos/leer";', EN_APP)).toEqual([]);
  });

  it("una mención en un comentario no cuenta", () => {
    expect(violacionesDeLecturaDirecta('// jamás movimientoEsperado ni import "@/esperados/leer"\n/* movimiento_esperado */\nexport const A = 1;', EN_APP)).toEqual([]);
  });

  it("brutoEsperado (de la conciliación) no es la tabla de esperados", () => {
    expect(violacionesDeLecturaDirecta("const x = f.brutoEsperado;", EN_APP)).toEqual([]);
  });
});

describe("control (b): el orden de las llamadas", () => {
  it("datosEsperados( después de await exigirDueno(): pasa", () => {
    const ok = "async function P() {\n  await exigirDueno();\n  const v = await datosDividendos(db);\n  const e = await datosEsperados(db, hoy);\n}";
    expect(violacionesDeOrden(ok, LLAMADA_DATOS_ESPERADOS, EXIGE_DUENO)).toEqual([]);
  });

  it("datosEsperados( ANTES de await exigirDueno(): falla", () => {
    const mal = "async function P() {\n  const e = await datosEsperados(db, hoy);\n  await exigirDueno();\n}";
    expect(violacionesDeOrden(mal, LLAMADA_DATOS_ESPERADOS, EXIGE_DUENO)).not.toEqual([]);
  });

  it("datosEsperados( sin exigir al dueño en ninguna parte: falla", () => {
    expect(violacionesDeOrden("const e = await datosEsperados(db, hoy);", LLAMADA_DATOS_ESPERADOS, EXIGE_DUENO)).not.toEqual([]);
  });

  it("un await exigirDueno() dentro de un comentario no cuenta como exigirlo", () => {
    const mal = "// await exigirDueno();\nconst e = await datosEsperados(db, hoy);";
    expect(violacionesDeOrden(mal, LLAMADA_DATOS_ESPERADOS, EXIGE_DUENO)).not.toEqual([]);
  });

  it("una llamada a datosEsperados( dentro de un comentario antes de exigirDueno no cuenta como llamada", () => {
    expect(violacionesDeOrden("// datosEsperados(db)\nawait exigirDueno();", LLAMADA_DATOS_ESPERADOS, EXIGE_DUENO)).toEqual([]);
  });

  it("sin la llamada no hay nada que decir, haya o no exigirDueno", () => {
    expect(violacionesDeOrden("const v = 1;", LLAMADA_DATOS_ESPERADOS, EXIGE_DUENO)).toEqual([]);
    expect(violacionesDeOrden("import { datosEsperados } from './x';\nawait exigirDueno();", LLAMADA_DATOS_ESPERADOS, EXIGE_DUENO)).toEqual([]);
  });

  it("esperadosDeLaHoja( después de datosDeHoja(: pasa; antes o sin él: falla", () => {
    const ok = "const datos = await datosDeHoja(db, especie, hoy);\nconst e = await esperadosDeLaHoja(db, datos.valor, hoy);";
    const antes = "const e = await esperadosDeLaHoja(db, x, hoy);\nconst datos = await datosDeHoja(db, especie, hoy);";
    const sin = "const e = await esperadosDeLaHoja(db, x, hoy);";
    expect(violacionesDeOrden(ok, LLAMADA_ESPERADOS_DE_LA_HOJA, DATOS_DE_HOJA)).toEqual([]);
    expect(violacionesDeOrden(antes, LLAMADA_ESPERADOS_DE_LA_HOJA, DATOS_DE_HOJA)).not.toEqual([]);
    expect(violacionesDeOrden(sin, LLAMADA_ESPERADOS_DE_LA_HOJA, DATOS_DE_HOJA)).not.toEqual([]);
  });

  it("un import de datosDeHoja (sin paréntesis) antes de la llamada no cuenta como haberlo llamado", () => {
    const mal = 'import { datosDeHoja } from "./datos";\nconst e = await esperadosDeLaHoja(db, x, hoy);';
    expect(violacionesDeOrden(mal, LLAMADA_ESPERADOS_DE_LA_HOJA, DATOS_DE_HOJA)).not.toEqual([]);
  });
});

describe("control (c): Yahoo en la serialización y la vista de los esperados", () => {
  const ARCHIVO = join(APP_DIVIDENDOS, "serializar-esperados.ts");

  it.each([
    'import { leerDividendos } from "@/dividendos/leer";',
    'import { c } from "@/dividendos/controles";',
    'import { y } from "@/dividendos/captura/yahoo-div";',
    'import { c } from "../../dividendos/controles";',
    'const m = await import("@/dividendos/leer");',
  ])("importar «%s» se detecta", (texto) => {
    expect(violacionesDeYahoo(texto, ARCHIVO)).not.toEqual([]);
  });

  it.each([
    "const y = filas.dividendoYahoo;",
    "type F = FilaYahoo;",
    'import { Yahoo } from "./Yahoo";',
    "const t = 'precio de Yahoo';",
  ])("nombrar Yahoo («%s») se detecta", (texto) => {
    expect(violacionesDeYahoo(texto, ARCHIVO)).not.toEqual([]);
  });

  it("un archivo limpio y una mención solo en comentario no disparan nada", () => {
    expect(violacionesDeYahoo('import type { EsperadoUnido } from "@/esperados/unidos";\nexport const f = 1;', ARCHIVO)).toEqual([]);
    expect(violacionesDeYahoo("// nunca de Yahoo\n/* dividendos/leer no */\nexport const f = 1;", ARCHIVO)).toEqual([]);
  });
});

describe("control (d): importar src/esperados desde lo que arma los totales", () => {
  const TOTAL = join(APP_DIVIDENDOS, "Panel.tsx");
  const RENGLONES = join(HOJA_OPERAR, "renglones.ts");

  it.each([
    'import type { EsperadoUnido } from "@/esperados/unidos";',
    'import { claveDeEsperado } from "@/esperados/planificar";',
    'import { TIPO_ESPERADO } from "@/esperados/tipos";',
    'const m = await import("@/esperados/union");',
    'import { x } from "../../esperados/unidos";',
    "import { x } from '@/esperados/montos';",
    'import type { Esperado } from "@/esperados/tipos.ts";',
    'import { x } from "@/esperados";',
  ])("«%s» se detecta", (texto) => {
    expect(importaEsperados(texto, TOTAL)).not.toEqual([]);
  });

  it("también desde src/operar/hoja (ruta relativa de tres niveles)", () => {
    expect(importaEsperados('import { x } from "../../esperados/unidos";', RENGLONES)).not.toEqual([]);
  });

  it("lo que no es src/esperados no dispara: datos-oficiales, plan, y una carpeta con el mismo prefijo", () => {
    for (const texto of [
      'import { c } from "@/datos-oficiales/decretos/cruce";',
      'import { t } from "@/plan/tenencia";',
      'import { x } from "@/esperados-viejos/algo";',
      'import { x } from "./esperados";',
      'import { y } from "react";',
    ]) {
      expect(importaEsperados(texto, TOTAL), texto).toEqual([]);
    }
  });

  it("una mención en un comentario no cuenta", () => {
    expect(importaEsperados('// import { x } from "@/esperados/unidos";\nexport const A = 1;', TOTAL)).toEqual([]);
  });
});
