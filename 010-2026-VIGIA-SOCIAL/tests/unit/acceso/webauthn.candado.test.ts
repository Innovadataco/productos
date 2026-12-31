/**
 * Candado: `src/acceso/webauthn.ts` es el único de `src/` que trae la librería de WebAuthn, y es solo de servidor.
 * `import type` queda libre porque desaparece al compilar.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, test } from "vitest";

const RAIZ = fileURLToPath(new URL("../../../", import.meta.url));
const UNICO = "src/acceso/webauthn.ts";
const LIBRERIA = /^@simplewebauthn\/server(?:\/|$)/;

function arbolDe(ruta: string, contenido: string): ts.SourceFile {
  return ts.createSourceFile(ruta, contenido, ts.ScriptTarget.Latest, true);
}

function soloTipos(nodo: ts.ImportDeclaration | ts.ExportDeclaration): boolean {
  if (ts.isExportDeclaration(nodo)) {
    if (nodo.isTypeOnly) return true;
    const nombres = nodo.exportClause;
    return !!nombres && ts.isNamedExports(nombres) && nombres.elements.every((e) => e.isTypeOnly);
  }
  const clausula = nodo.importClause;
  if (!clausula) return false;
  if (clausula.isTypeOnly) return true;
  const nombres = clausula.namedBindings;
  if (clausula.name || !nombres || !ts.isNamedImports(nombres)) return false;
  return nombres.elements.length > 0 && nombres.elements.every((e) => e.isTypeOnly);
}

/** El módulo que este nodo trae en tiempo de ejecución, o `null`. */
function moduloTraido(nodo: ts.Node): string | null {
  if (ts.isImportDeclaration(nodo) || ts.isExportDeclaration(nodo)) {
    const de = nodo.moduleSpecifier;
    return de && ts.isStringLiteralLike(de) && !soloTipos(nodo) ? de.text : null;
  }
  if (ts.isCallExpression(nodo)) {
    const llama = nodo.expression;
    const esTraida = llama.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(llama) && llama.text === "require");
    const de = nodo.arguments[0];
    return esTraida && de && ts.isStringLiteralLike(de) ? de.text : null;
  }
  return null;
}

function traeLaLibreria(ruta: string, contenido: string): boolean {
  const visitar = (nodo: ts.Node): boolean =>
    LIBRERIA.test(moduloTraido(nodo) ?? "") || (nodo.forEachChild((hijo) => visitar(hijo) || undefined) ?? false);
  return visitar(arbolDe(ruta, contenido));
}

const fuentes = readdirSync(join(RAIZ, "src"), { recursive: true, withFileTypes: true })
  .filter((e) => e.isFile() && /\.(?:ts|tsx|js|jsx|mjs|cjs|mts|cts)$/.test(e.name))
  .map((e) => relative(RAIZ, join(e.parentPath, e.name)));

describe("la librería de WebAuthn solo entra por una puerta", () => {
  test("solo src/acceso/webauthn.ts la trae", () => {
    const quienes = fuentes.filter((ruta) => traeLaLibreria(ruta, readFileSync(join(RAIZ, ruta), "utf8")));

    expect(quienes).toEqual([UNICO]);
  });

  test("y lo primero que hace es declararse de servidor", () => {
    const primera = arbolDe(UNICO, readFileSync(join(RAIZ, UNICO), "utf8")).statements[0];

    expect(primera?.getText()).toBe('import "server-only";');
  });

  test.each([
    'import { verifyRegistrationResponse } from "@simplewebauthn/server";',
    'import * as w from "@simplewebauthn/server/helpers";',
    'import "@simplewebauthn/server";',
    'export * from "@simplewebauthn/server";',
    'export { verifyRegistrationResponse } from "@simplewebauthn/server";',
    'const w = await import("@simplewebauthn/server");',
    'const w = require("@simplewebauthn/server");',
    'import { type A, b } from "@simplewebauthn/server";',
  ])("el analizador ve: %s", (linea) => {
    expect(traeLaLibreria("src/x.ts", linea)).toBe(true);
  });

  test.each([
    'import type { A } from "@simplewebauthn/server";',
    'import { type A } from "@simplewebauthn/server";',
    'export type { A } from "@simplewebauthn/server";',
    'import { startRegistration } from "@simplewebauthn/browser";',
    '// import { x } from "@simplewebauthn/server";',
  ])("el analizador deja pasar: %s", (linea) => {
    expect(traeLaLibreria("src/x.ts", linea)).toBe(false);
  });
});
