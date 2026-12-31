/** Lectura del código con el árbol de TypeScript: un comentario o una cadena no engañan a los candados. */
import { posix } from "node:path";
import ts from "typescript";

const arboles = new Map<string, ts.SourceFile>();

/** El árbol de un archivo, analizado una sola vez mientras su texto no cambie: es lo que más tarda en estos candados. */
export function arbolDe(ruta: string, texto: string): ts.SourceFile {
  const guardado = arboles.get(ruta);
  if (guardado?.text === texto) return guardado;
  const arbol = ts.createSourceFile(ruta, texto, ts.ScriptTarget.Latest, true);
  arboles.set(ruta, arbol);
  return arbol;
}

export function nodos(ruta: string, texto: string): ts.Node[] {
  const todos: ts.Node[] = [];
  const visitar = (nodo: ts.Node): void => {
    todos.push(nodo);
    ts.forEachChild(nodo, visitar);
  };
  visitar(arbolDe(ruta, texto));
  return todos;
}

export const literal = (n: ts.Node | undefined) => (n && ts.isStringLiteralLike(n) ? n.text : undefined);

/** El nombre escrito en `a.b`, `a["b"]`, `b` o `"b"`. */
export const nombreDe = (n: ts.Node | undefined) => (n && ts.isIdentifier(n) ? n.text : literal(n));

/** `origen` queda sin definir cuando se arma en ejecución. */
export interface Importacion {
  readonly origen: string | undefined;
  readonly soloTipos: boolean;
}

export function importacion(nodo: ts.Node): Importacion | null {
  if (ts.isImportDeclaration(nodo)) {
    return { origen: literal(nodo.moduleSpecifier), soloTipos: nodo.importClause?.isTypeOnly === true };
  }
  if (ts.isExportDeclaration(nodo)) {
    return nodo.moduleSpecifier ? { origen: literal(nodo.moduleSpecifier), soloTipos: nodo.isTypeOnly } : null;
  }
  if (!ts.isCallExpression(nodo)) return null;
  const llamado = nodo.expression;
  const carga = llamado.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(llamado) && llamado.text === "require");
  return carga ? { origen: literal(nodo.arguments[0]), soloTipos: false } : null;
}

export const importaciones = (ruta: string, texto: string): Importacion[] =>
  nodos(ruta, texto).flatMap((n) => importacion(n) ?? []);

/** A dónde apunta, sin extensión; `null` si es un paquete. */
export function destino(ruta: string, origen: string): string | null {
  const sinExtension = origen.replace(/\.(?:ts|tsx|js|jsx|mjs)$/, "");
  if (sinExtension.startsWith("@/")) return `src/${sinExtension.slice(2)}`;
  return sinExtension.startsWith(".") ? posix.join(posix.dirname(ruta), sinExtension) : null;
}
