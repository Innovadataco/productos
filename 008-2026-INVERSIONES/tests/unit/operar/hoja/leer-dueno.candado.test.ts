// H10 · B-N1: el candado cubre TODO src (no solo src/app) y cuenta también `import(` y `require(`; y el rol del dueño no se escribe como literal
// (`rol: "DUENO"`) fuera de src/auth: quien necesite saber si es el dueño usa `esDueno`/`exigirDueno`.
// HOJA-SEC A1 · candado: todo archivo de src/app que importe el lector de la hoja (`@/operar/hoja/leer`) exige al dueño ANTES de
// llamar a `leerEspecie(` (`await exigirDueno()` en páginas, `exigirDuenoApi(` en la API) y nunca usa `exigirSesion`: /operar deja
// entrar a la familia y la hoja es del dueño. Con control positivo y negativo sobre fuentes inventadas, y la prueba sobre el árbol real.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = new URL("../../../../", import.meta.url).pathname;
const SRC = join(RAIZ, "src");
const APP = join(SRC, "app");
const DEL_LECTOR = join("operar", "hoja", "leer.ts");
const leer = (r: string) => readFileSync(r, "utf8");

function archivos(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((n) => {
    const ruta = join(dir, n);
    return statSync(ruta).isDirectory() ? archivos(ruta) : /\.(ts|tsx)$/.test(n) ? [ruta] : [];
  });
}

/** Un comentario que diga «await exigirDueno()» (o un import) no cuenta. */
const sinComentarios = (t: string): string => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

/** Los especificadores que un archivo importa: `from "x"`, `import "x"`, `import("x")` y `require("x")`, con comillas simples, dobles o de plantilla. */
const especificadores = (fuente: string): string[] =>
  [...sinComentarios(fuente).matchAll(/(?:\bfrom\s+|^\s*import\s+|\bimport\s*\(\s*|\brequire\s*\(\s*)["'`]([^"'`]+)["'`]/gm)].map((m) => m[1]!);

/** A dónde apunta un especificador desde `archivo`: `@/x` es src/x; `./x` y `../x` se resuelven contra la carpeta del archivo; un paquete o `node:` no es una ruta (null). Sin extensión ni /index. */
function resolverEspecificador(especificador: string, archivo: string): string | null {
  const ruta = especificador.startsWith("@/") ? resolve(SRC, especificador.slice(2)) : /^\.\.?\//.test(especificador) ? resolve(dirname(archivo), especificador) : null;
  return ruta === null ? null : ruta.replace(/\.(?:tsx?|mjs|cjs|js)$/, "").replace(/\/index$/, "");
}

const LECTOR = join(SRC, "operar", "hoja", "leer");

/** ¿`archivo` (con ese `fuente`) importa el lector de la hoja? (`from`, `import(` o `require(`; alias o ruta relativa corta o larga, resuelta contra el archivo). */
export const importaElLector = (fuente: string, archivo: string): boolean =>
  especificadores(fuente).some((e) => resolverEspecificador(e, archivo) === LECTOR);

/** ¿Escribe el rol del dueño como literal? Solo src/auth puede. */
export const usaRolDuenoLiteral = (t: string): boolean => /\brol\s*:\s*["'`]DUENO["'`]/.test(t);

/** Lo que le falta al archivo para poder leer la hoja: exigir al dueño antes de `leerEspecie(`, y nunca `exigirSesion`. */
export function violacionesDelLector(fuente: string): string[] {
  const t = sinComentarios(fuente);
  const lectura = t.search(/\bleerEspecie\s*\(/);
  const dueno = t.search(/await\s+exigirDueno\s*\(\s*\)|\bexigirDuenoApi\s*\(/);
  return [
    ...(dueno < 0 ? ["no exige al dueño (exigirDueno o exigirDuenoApi)"] : []),
    ...(dueno >= 0 && lectura >= 0 && lectura < dueno ? ["lee antes de exigir al dueño"] : []),
    ...(/\bexigirSesion(Api)?\b/.test(t) ? ["usa exigirSesion"] : []),
  ];
}

describe("controles positivos y negativos", () => {
  const DESDE_APP = join(SRC, "app", "operar", "hoja", "datos.ts");
  const IMPORTA = 'import { leerEspecie } from "@/operar/hoja/leer";\n';
  it("un archivo que lee sin exigir al dueño se detecta", () => {
    expect(violacionesDelLector(`${IMPORTA}export async function p() { await leerEspecie(db, u, id, hoy); }`)).toEqual(["no exige al dueño (exigirDueno o exigirDuenoApi)"]);
  });
  it("leer ANTES de exigir al dueño se detecta", () => {
    expect(violacionesDelLector(`${IMPORTA}async function p() { await leerEspecie(db, u, id, hoy); await exigirDueno(); }`)).toContain("lee antes de exigir al dueño");
  });
  it("exigirSesion (la familia entra) se detecta, aunque también se exija al dueño; y exigirSesionApi igual", () => {
    expect(violacionesDelLector(`${IMPORTA}async function p() { await exigirSesion(); await exigirDueno(); await leerEspecie(); }`)).toContain("usa exigirSesion");
    expect(violacionesDelLector(`${IMPORTA}async function p(r) { await exigirSesionApi(r); await exigirDuenoApi(r); await leerEspecie(); }`)).toContain("usa exigirSesion");
  });
  it("exigir al dueño y luego leer pasa, en página y en API", () => {
    expect(violacionesDelLector(`${IMPORTA}async function p() { const u = await exigirDueno(); return leerEspecie(db, u, id, hoy); }`)).toEqual([]);
    expect(violacionesDelLector(`${IMPORTA}async function g(r) { const s = await exigirDuenoApi(r); if (!s.ok) return s.respuesta; return leerEspecie(db, s.usuario, id, hoy); }`)).toEqual([]);
  });
  it("un comentario que nombra exigirDueno no cuenta como exigirlo (ni en línea ni en bloque)", () => {
    expect(violacionesDelLector(`${IMPORTA}// await exigirDueno() va luego\nasync function p() { await leerEspecie(); }`)).toEqual(["no exige al dueño (exigirDueno o exigirDuenoApi)"]);
    expect(violacionesDelLector(`${IMPORTA}/* await exigirDueno() */ async function p() { await leerEspecie(); }`)).toEqual(["no exige al dueño (exigirDueno o exigirDuenoApi)"]);
  });
  it("B-N1 · cuenta el import dinámico y el require, y las tres comillas", () => {
    expect(importaElLector('const m = await import("@/operar/hoja/leer");', DESDE_APP)).toBe(true);
    expect(importaElLector("const m = import( '../../../operar/hoja/leer' );", DESDE_APP)).toBe(true);
    expect(importaElLector("const m = require(`@/operar/hoja/leer`);", DESDE_APP)).toBe(true);
    expect(importaElLector('const m = require("@/operar/hoja/leer-otro");', DESDE_APP)).toBe(false);
  });
  it("B-N1 · el literal `rol: \"DUENO\"` se detecta (también con comillas simples o de plantilla y con espacios)", () => {
    for (const t of ['{ rol: "DUENO" }', "{ rol:'DUENO' }", "{ rol : `DUENO` }"]) expect(usaRolDuenoLiteral(t), t).toBe(true);
    for (const t of ['{ rol: "FAMILIA" }', "esDueno(u)", 'const ROLES = ["DUENO"]']) expect(usaRolDuenoLiteral(t), t).toBe(false);
  });
  it("detecta el import por alias y por ruta relativa, y no confunde otros módulos de la hoja", () => {
    expect(importaElLector('import { leerEspecie } from "@/operar/hoja/leer";', DESDE_APP)).toBe(true);
    expect(importaElLector("import { leerEspecie } from '../../../operar/hoja/leer';", DESDE_APP)).toBe(true);
    expect(importaElLector('import { armarPlan } from "@/operar/hoja/plan";', DESDE_APP)).toBe(false);
    expect(importaElLector('import { x } from "@/operar/hoja/leer-otro";', DESDE_APP)).toBe(false);
  });
});

// H10-REV (seguridad B1) · el candado resuelve el especificador contra el ARCHIVO que importa: `./leer` desde src/operar/hoja y `../hoja/leer` desde un hermano llegan al
// lector igual que `@/operar/hoja/leer`, y `./leer` desde otra carpeta (que tiene su propio leer) NO. Con controles negativos.
describe("H10-REV B1 · importaciones relativas cortas y alias, resueltos con path", () => {
  const LECTOR_DESDE = (archivo: string, especificador: string, forma = 'import { leerEspecie } from "%s";') => importaElLector(forma.replace("%s", especificador), join(SRC, archivo));
  it("el alias @/ llega al lector desde cualquier archivo", () => {
    expect(LECTOR_DESDE("app/operar/hoja/datos.ts", "@/operar/hoja/leer")).toBe(true);
    expect(LECTOR_DESDE("app/operar/hoja/datos.ts", "@/operar/hoja/leer.ts")).toBe(true);
  });
  it("`./leer` desde la carpeta del lector (src/operar/hoja) es el lector", () => {
    expect(LECTOR_DESDE("operar/hoja/otro.ts", "./leer")).toBe(true);
    expect(LECTOR_DESDE("operar/hoja/otro.ts", "./leer.ts")).toBe(true);
  });
  it("`../hoja/leer` desde un hermano (src/operar/pantalla) es el lector; también con `../../operar/hoja/leer` desde src/app", () => {
    expect(LECTOR_DESDE("operar/pantalla/x.ts", "../hoja/leer")).toBe(true);
    expect(LECTOR_DESDE("operar/hoja/sub/x.ts", "../leer")).toBe(true);
    expect(LECTOR_DESDE("app/x.ts", "../operar/hoja/leer")).toBe(true);
  });
  it("las tres formas de importar (from, import() y require) y las tres comillas, con la ruta corta", () => {
    expect(LECTOR_DESDE("operar/hoja/otro.ts", "./leer", 'const m = await import("%s");')).toBe(true);
    expect(LECTOR_DESDE("operar/hoja/otro.ts", "./leer", "const m = require('%s');")).toBe(true);
    expect(LECTOR_DESDE("operar/hoja/otro.ts", "./leer", "const m = require(`%s`);")).toBe(true);
  });
  it("NEGATIVO · `./leer` desde otra carpeta (src/app/operar/hoja, que no es el lector) y los parecidos NO cuentan", () => {
    expect(LECTOR_DESDE("app/operar/hoja/otro.ts", "./leer")).toBe(false);
    expect(LECTOR_DESDE("operar/pantalla/x.ts", "./leer")).toBe(false);
    expect(LECTOR_DESDE("operar/hoja/otro.ts", "./leer-otro")).toBe(false);
    expect(LECTOR_DESDE("operar/hoja/otro.ts", "./leer/otro")).toBe(false);
    expect(LECTOR_DESDE("operar/hoja/otro.ts", "./plan")).toBe(false);
    expect(LECTOR_DESDE("app/operar/hoja/otro.ts", "../../operar/hoja/leer")).toBe(false); // resuelve a src/app/operar/hoja/leer, no al lector
    expect(LECTOR_DESDE("app/operar/hoja/otro.ts", "@/operar/hoja/leer-otro")).toBe(false);
  });
  it("NEGATIVO · un paquete externo llamado «leer» o un especificador que no es ruta no cuenta", () => {
    expect(LECTOR_DESDE("operar/hoja/otro.ts", "leer")).toBe(false);
    expect(LECTOR_DESDE("operar/hoja/otro.ts", "node:fs")).toBe(false);
  });
  it("un comentario que nombra el import no lo cuenta", () => {
    expect(importaElLector('// import { x } from "./leer";\nconst a = 1;', join(SRC, "operar/hoja/otro.ts"))).toBe(false);
  });
});

describe("el árbol real de TODO src (B-N1)", () => {
  const importan = archivos(SRC).filter((f) => relative(SRC, f) !== DEL_LECTOR && importaElLector(leer(f), f));
  it("todo archivo que importa el lector de la hoja exige al dueño antes de leer y nunca usa exigirSesion", () => {
    expect(importan.flatMap((f) => violacionesDelLector(leer(f)).map((v) => `${relative(SRC, f)}: ${v}`))).toEqual([]);
  });
  it("el rol del dueño no se escribe como literal fuera de src/auth", () => {
    const fuera = archivos(SRC).filter((f) => !relative(SRC, f).startsWith("auth/") && usaRolDuenoLiteral(sinComentarios(leer(f))));
    expect(fuera.map((f) => relative(SRC, f))).toEqual([]);
  });
});

describe("un único punto de entrada (HOJA-SEC M1)", () => {
  it("solo src/app/operar/hoja/datos.ts importa el lector de la hoja: la pantalla pasa por él", () => {
    const importan = archivos(SRC).filter((f) => relative(SRC, f) !== DEL_LECTOR && importaElLector(leer(f), f)).map((f) => relative(SRC, f));
    expect(importan).toEqual([join("app", "operar", "hoja", "datos.ts")]);
  });

  it("ese punto de entrada es de servidor (server-only) y registra los fallos con registrarFalloDeBase", () => {
    const t = leer(join(APP, "operar", "hoja", "datos.ts"));
    expect(t).toMatch(/^import "server-only";/m);
    expect(t).toMatch(/\bregistrarFalloDeBase\s*\(/);
  });
});
