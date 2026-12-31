/**
 * Candado de §1.1: el navegador solo puede importar `contrato.ts`, así que ese archivo no arrastra nada del servidor, y
 * todo lo demás de `src/acceso/` empieza con `import "server-only"`. Se lee el árbol de TypeScript, no el texto.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, test } from "vitest";
import { RUTA_PRIMERA_VEZ } from "@/acceso/contrato";

const RAIZ = fileURLToPath(new URL("../../..", import.meta.url));
const CARPETA = join(RAIZ, "src/acceso");
const CONTRATO = "src/acceso/contrato.ts";

const arbolDe = (contenido: string) => ts.createSourceFile("x.ts", contenido, ts.ScriptTarget.Latest, true);

function todos(nodo: ts.Node): ts.Node[] {
  const hijos: ts.Node[] = [];
  nodo.forEachChild((hijo) => void hijos.push(hijo));
  return [nodo, ...hijos.flatMap(todos)];
}

/** Lo que dejaría rastro al compilar: un import o un reexport sin `type`, o una carga dinámica. */
function traeValores(contenido: string): boolean {
  return todos(arbolDe(contenido)).some((nodo) => {
    if (ts.isImportDeclaration(nodo)) return !nodo.importClause?.isTypeOnly;
    if (ts.isExportDeclaration(nodo)) return Boolean(nodo.moduleSpecifier) && !nodo.isTypeOnly;
    if (ts.isImportEqualsDeclaration(nodo)) return !nodo.isTypeOnly;
    if (!ts.isCallExpression(nodo)) return false;
    const llamado = nodo.expression;
    return llamado.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(llamado) && llamado.text === "require");
  });
}

function empiezaConServerOnly(contenido: string): boolean {
  const [primera] = arbolDe(contenido).statements;
  return (
    primera !== undefined &&
    ts.isImportDeclaration(primera) &&
    !primera.importClause &&
    ts.isStringLiteral(primera.moduleSpecifier) &&
    primera.moduleSpecifier.text === "server-only"
  );
}

const fuentes = () =>
  readdirSync(CARPETA, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => relative(RAIZ, join(e.parentPath, e.name)));
const leer = (ruta: string) => readFileSync(join(RAIZ, ruta), "utf8");

describe("el detector de imports de valor", () => {
  test.each([
    'import { x } from "y";',
    'import x from "y";',
    'import "server-only";',
    'import { type X } from "y";',
    'export { x } from "y";',
    'export * from "y";',
    'const m = await import("y");',
    'const m = require("y");',
  ])("ve %s", (contenido) => expect(traeValores(contenido)).toBe(true));

  test.each([
    'import type { X } from "y";',
    'export type { X } from "y";',
    'export const A = "/a";',
  ])("admite %s", (contenido) => expect(traeValores(contenido)).toBe(false));

  test("exige server-only como primera sentencia", () => {
    expect(empiezaConServerOnly('/** c */\nimport "server-only";\n')).toBe(true);
    expect(empiezaConServerOnly('import { a } from "b";\nimport "server-only";')).toBe(false);
    expect(empiezaConServerOnly('import x from "server-only";')).toBe(false);
    expect(empiezaConServerOnly("")).toBe(false);
  });
});

describe("src/acceso/", () => {
  test("contrato.ts no arrastra servidor", () => {
    expect(traeValores(leer(CONTRATO))).toBe(false);
  });

  test("todo lo demás empieza con server-only", () => {
    const resto = fuentes().filter((ruta) => ruta !== CONTRATO);
    expect(resto.length).toBeGreaterThan(0);
    expect(resto.filter((ruta) => !empiezaConServerOnly(leer(ruta)))).toEqual([]);
  });

  test("la ruta de la primera vez es la acordada", () => {
    expect(RUTA_PRIMERA_VEZ).toBe("/primera-vez");
  });
});
