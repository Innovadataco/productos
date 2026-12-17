// D-038 §4, criterio 10 (spec v0.44) · CANDADO: ninguna ruta de producción llama al lector de filas guardadas hasta que exista el lector de D-038.
// QUÉ CUBRE: todo archivo .ts/.tsx bajo src/ (recorrido recursivo) salvo senales-guardadas.ts, que las define. Con el compilador de TypeScript (no con una regex) se marca:
// (1) todo IDENTIFICADOR `leerFilaGuardada` o `leerSenalesGuardadas` (llamada directa, referencia por nombre sin llamar, `import { x as alias }`, `export { x } from`, `export { x }`,
//     desestructuración `const { x } = …`, acceso `ns.x`); (2) el nombre como cadena literal (`ns["x"]`, `Reflect.get(ns, "x")`); (3) `import * as ns from "…/senales-guardadas"`, `export * from "…/senales-guardadas"`,
//     `import("…/senales-guardadas")` y `require("…/senales-guardadas")` (alcanzan las funciones sin nombrarlas). Los comentarios no cuentan. `import type` del módulo tampoco.
// QUÉ NO CUBRE: un acceso por nombre calculado en ejecución (`ns[k]` con `k` armado en tiempo de ejecución); un módulo intermedio que reexporte con otro nombre a través de un archivo ajeno a src/;
// código fuera de src/ (scripts/, tests/); una copia del lector con otro nombre. Candado de lectura del código fuente: no ejecuta nada y no usa base.
// Cuando exista el lector de D-038 (recalcula o rechaza la fila), este candado se retira en el mismo PR, a propósito.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve, sep } from "node:path";
import ts from "typescript";
import { afterEach, describe, expect, it } from "vitest";

const NOMBRES = ["leerFilaGuardada", "leerSenalesGuardadas"] as const;
const MODULO = "senales-guardadas";
/** El único archivo de producción donde viven las definiciones (relativo a la raíz de 008, con «/»). */
const DEFINIDORES: readonly string[] = ["src/operar/guardadas/senales-guardadas.ts"];

const MENSAJE =
  "El lector de D-038 recalcula o rechaza la fila (D-038 §4, criterio 10, spec v0.44) antes de que una ruta de producción la use; " +
  "por eso leerFilaGuardada y leerSenalesGuardadas no se pueden llamar desde producción hasta que ese lector exista. " +
  "Quite la referencia o implemente primero el lector de D-038.";

/** Cada referencia prohibida de un fuente: «ruta:línea · qué». Sin tocar disco. */
function referenciasProhibidas(ruta: string, texto: string): string[] {
  const sf = ts.createSourceFile(ruta, texto, ts.ScriptTarget.Latest, true, ruta.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const hallazgos: string[] = [];
  const esNombre = (t: string): boolean => (NOMBRES as readonly string[]).includes(t);
  const esDelModulo = (t: string): boolean => t === MODULO || t.endsWith(`/${MODULO}`);
  const marca = (n: ts.Node, que: string): void => {
    hallazgos.push(`${ruta}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1} · ${que}`);
  };
  const visitar = (n: ts.Node): void => {
    if (ts.isIdentifier(n) && esNombre(n.text)) marca(n, `referencia al identificador ${n.text}`);
    else if ((ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) && esNombre(n.text)) marca(n, `el nombre ${n.text} como cadena`);
    else if (ts.isImportDeclaration(n) && ts.isStringLiteral(n.moduleSpecifier) && esDelModulo(n.moduleSpecifier.text) && n.importClause?.isTypeOnly !== true
      && n.importClause?.namedBindings !== undefined && ts.isNamespaceImport(n.importClause.namedBindings)) marca(n, `import * de ${MODULO} (alcanza las funciones sin nombrarlas)`);
    else if (ts.isExportDeclaration(n) && !n.isTypeOnly && n.moduleSpecifier !== undefined && ts.isStringLiteral(n.moduleSpecifier) && esDelModulo(n.moduleSpecifier.text)
      && (n.exportClause === undefined || ts.isNamespaceExport(n.exportClause))) marca(n, `export * de ${MODULO} (reexporta las funciones sin nombrarlas)`);
    else if (ts.isCallExpression(n) && n.arguments.length > 0 && ts.isStringLiteralLike(n.arguments[0]!) && esDelModulo((n.arguments[0] as ts.StringLiteralLike).text)
      && (n.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(n.expression) && n.expression.text === "require"))) marca(n, `carga de ${MODULO} en ejecución (import() o require)`);
    ts.forEachChild(n, visitar);
  };
  visitar(sf);
  return hallazgos;
}

/** Todos los .ts/.tsx bajo `dir`, con rutas relativas a `raiz` y separador «/». */
function fuentesBajo(raiz: string, dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return fuentesBajo(raiz, p);
    return /\.(ts|tsx)$/.test(e.name) ? [relative(raiz, p).split(sep).join("/")] : [];
  });
}

/** Lo que el candado reporta para un árbol (`raiz` con su `src/`). */
function violaciones(raiz: string): string[] {
  return fuentesBajo(raiz, join(raiz, "src"))
    .filter((r) => !DEFINIDORES.includes(r))
    .flatMap((r) => referenciasProhibidas(r, readFileSync(join(raiz, r), "utf8")));
}

const RAIZ = resolve(process.cwd());

// El recorrido parsea todo src/ con el compilador de TypeScript: ~0,3 s en local, ~1,3 s con cobertura v8 y más de 5 s (el plazo por omisión) en el CI, con la suite entera en paralelo.
const PLAZO_DEL_RECORRIDO = 60_000;

describe("ninguna ruta de producción llama al lector de filas guardadas (D-038 §4, criterio 10)", () => {
  it("el alcance es el correcto: el recorrido ve src/ y el archivo que define las funciones", { timeout: PLAZO_DEL_RECORRIDO }, () => {
    const todos = fuentesBajo(RAIZ, join(RAIZ, "src"));
    expect(todos.length).toBeGreaterThan(50);
    for (const d of DEFINIDORES) expect(todos, d).toContain(d);
    expect(todos.some((r) => r.startsWith("tests/"))).toBe(false);
    for (const n of NOMBRES) expect(readFileSync(join(RAIZ, DEFINIDORES[0]!), "utf8"), `${n} sigue definida`).toContain(`export function ${n}(`);
  });

  it("hoy no hay ninguna referencia de producción fuera de donde se definen", { timeout: PLAZO_DEL_RECORRIDO }, () => {
    const v = violaciones(RAIZ);
    expect(v, `${MENSAJE}\n${v.join("\n")}`).toEqual([]);
  });
});

describe("el detector (control positivo: cada forma de referencia se atrapa)", () => {
  const atrapa = (fuente: string): string[] => referenciasProhibidas("src/x.ts", fuente);
  it.each([
    ["llamada directa", 'import { leerFilaGuardada } from "@/operar/guardadas/senales-guardadas";\nexport const f = (x: unknown) => leerFilaGuardada(x);\n'],
    ["llamada directa a leerSenalesGuardadas", 'import { leerSenalesGuardadas } from "./senales-guardadas";\nleerSenalesGuardadas({}, {});\n'],
    ["importación con alias", 'import { leerFilaGuardada as leer } from "./senales-guardadas";\nexport const g = leer;\n'],
    ["importación con alias de la otra", 'import { leerSenalesGuardadas as ls } from "./senales-guardadas";\nvoid ls;\n'],
    ["reexportación con nombre", 'export { leerFilaGuardada } from "./senales-guardadas";\n'],
    ["reexportación con alias", 'export { leerFilaGuardada as lector } from "./senales-guardadas";\n'],
    ["reexportación de la otra función", 'export { leerSenalesGuardadas } from "./senales-guardadas";\n'],
    ["reexportación en dos pasos", 'import { leerFilaGuardada } from "./senales-guardadas";\nexport { leerFilaGuardada };\n'],
    ["referencia por nombre sin llamar", 'import { leerFilaGuardada } from "./senales-guardadas";\nexport const tabla = [leerFilaGuardada];\n'],
    ["referencia por nombre, pasada como argumento", 'const m = (xs: unknown[]) => xs.map(leerFilaGuardada);\n'],
    ["referencia por nombre, asignada", 'const f = leerFilaGuardada;\n'],
    ["acceso por espacio de nombres", 'import * as g from "./senales-guardadas";\nexport const h = (x: unknown) => g.leerFilaGuardada(x);\n'],
    ["desestructuración de un import dinámico", 'const { leerFilaGuardada } = await import("./senales-guardadas");\n'],
    ["acceso con corchetes y cadena", 'declare const g: Record<string, unknown>;\nconst f = g["leerFilaGuardada"];\n'],
    ["nombre como cadena en una llamada", 'declare const g: object;\nReflect.get(g, "leerSenalesGuardadas");\n'],
    ["nombre en plantilla sin sustituciones", "declare const g: Record<string, unknown>;\nconst f = g[`leerFilaGuardada`];\n"],
    ["importación de espacio de nombres sin nombrar la función", 'import * as g from "@/operar/guardadas/senales-guardadas";\nexport { g };\n'],
    ["export * del módulo", 'export * from "./senales-guardadas";\n'],
    ["export * as del módulo", 'export * as g from "./senales-guardadas";\n'],
    ["import dinámico del módulo", 'export const cargar = () => import("./senales-guardadas");\n'],
    ["require del módulo", 'const g = require("./senales-guardadas");\n'],
    ["método de una clase con ese nombre", "class A { leerFilaGuardada() {} }\n"],
    ["función local del mismo nombre", "function leerFilaGuardada() {}\n"],
  ])("atrapa: %s", (_nombre, fuente) => {
    expect(atrapa(fuente).length).toBeGreaterThan(0);
  });

  it("atrapa la llamada dentro de JSX de un .tsx", () => {
    const f = 'import { leerFilaGuardada } from "./senales-guardadas";\nexport const C = () => <p>{String(leerFilaGuardada({}))}</p>;\n';
    expect(referenciasProhibidas("src/app/x.tsx", f).length).toBeGreaterThan(0);
  });

  it("la referencia dice archivo y línea", () => {
    const r = atrapa('const a = 1;\nconst b = 2;\nconst c = leerFilaGuardada;\n');
    expect(r).toHaveLength(1);
    expect(r[0]).toContain("src/x.ts:3");
    expect(r[0]).toContain("leerFilaGuardada");
  });

  it.each([
    ["comentario de línea", "// leerFilaGuardada(x)\nexport const a = 1;\n"],
    ["comentario de bloque", "/** Quien la usa es `leerSenalesGuardadas` (senales-guardadas.ts). */\nexport const a = 1;\n"],
    ["import type del módulo", 'import type { SenalesLeidas } from "./senales-guardadas";\nexport type T = SenalesLeidas;\n'],
    ["otro nombre parecido", "export const leerFilaGuardadaX = 1;\nexport const aleerFilaGuardada = 2;\n"],
    ["un import de otro módulo", 'import { huellaSimulacion } from "./huella";\nhuellaSimulacion;\n'],
    ["texto largo que contiene el nombre", 'export const t = "ver leerFilaGuardada en la ficha";\n'],
    ["archivo vacío", ""],
  ])("no marca: %s", (_nombre, fuente) => {
    expect(atrapa(fuente)).toEqual([]);
  });
});

describe("el recorrido sobre un árbol temporal (control positivo de punta a punta; nada se escribe en src/)", () => {
  const temporales: string[] = [];
  afterEach(() => { while (temporales.length > 0) rmSync(temporales.pop()!, { recursive: true, force: true }); });
  const arbol = (archivos: Readonly<Record<string, string>>): string => {
    const raiz = mkdtempSync(join(tmpdir(), "candado-lector-"));
    temporales.push(raiz);
    for (const [r, t] of Object.entries(archivos)) { mkdirSync(join(raiz, r, ".."), { recursive: true }); writeFileSync(join(raiz, r), t); }
    return raiz;
  };
  const DEFINICION = "export function leerFilaGuardada(f: unknown) { return f; }\nexport function leerSenalesGuardadas(r: unknown, v: unknown) { return [r, v]; }\n";

  it("un árbol sin llamadas, con la definición, queda en verde", () => {
    const raiz = arbol({ [DEFINIDORES[0]!]: DEFINICION, "src/app/a.ts": "export const a = 1;\n" });
    expect(violaciones(raiz)).toEqual([]);
  });
  it("una llamada en un subdirectorio profundo y en un .tsx se atrapa, con su ruta", () => {
    const raiz = arbol({
      [DEFINIDORES[0]!]: DEFINICION,
      "src/app/api/operar/x/route.ts": 'import { leerFilaGuardada as l } from "@/operar/guardadas/senales-guardadas";\nexport const r = (x: unknown) => l(x);\n',
      "src/app/operar/P.tsx": 'import { leerSenalesGuardadas } from "@/operar/guardadas/senales-guardadas";\nexport const P = () => <i>{String(leerSenalesGuardadas({}, {}))}</i>;\n',
      "src/operar/guardadas/otro.ts": 'export { leerFilaGuardada } from "./senales-guardadas";\n',
    });
    const v = violaciones(raiz);
    expect(v.some((x) => x.startsWith("src/app/api/operar/x/route.ts:1"))).toBe(true);
    expect(v.some((x) => x.startsWith("src/app/operar/P.tsx:1"))).toBe(true);
    expect(v.some((x) => x.startsWith("src/operar/guardadas/otro.ts:1"))).toBe(true);
  });
  it("la definición misma no se marca, pero una copia de ese archivo en otra ruta sí", () => {
    const raiz = arbol({ [DEFINIDORES[0]!]: DEFINICION, "src/operar/guardadas/copia/senales-guardadas.ts": DEFINICION });
    const v = violaciones(raiz);
    expect(v.length).toBeGreaterThan(0);
    expect(v.every((x) => x.startsWith("src/operar/guardadas/copia/senales-guardadas.ts:"))).toBe(true);
  });
  it("el mensaje de falla nombra D-038, el criterio 10, la spec v0.44 y que el lector recalcula o rechaza", () => {
    expect(MENSAJE).toContain("D-038 §4, criterio 10, spec v0.44");
    expect(MENSAJE).toContain("recalcula o rechaza la fila");
    expect(MENSAJE).toContain("no se pueden llamar desde producción hasta que ese lector exista");
  });
  it("lo temporal queda fuera de src/ (nada se escribe en el árbol real)", () => {
    expect(temporales.every((t) => !t.startsWith(join(RAIZ, "src")))).toBe(true);
  });
});
