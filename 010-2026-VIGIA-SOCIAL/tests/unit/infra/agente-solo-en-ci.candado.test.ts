/** Las pruebas de integración que encienden el agente se niegan solas fuera del CI, antes de hacer nada. */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, test } from "vitest";
import { exigirCiParaEncenderElAgente } from "../../integracion/apoyo/solo-en-ci";

const APOYO = "exigirCiParaEncenderElAgente";
const ENCIENDEN = new Set(["correrAgente", "crearAgente", "crearCiclos"]);
const PRINCIPAL = "agente/principal";
/** Con npm: `npm run agente`, en una cadena o en sus argumentos. «agente» a solas es también un rol de la base. */
const COMANDO = /\brun agente\b/;
const CARPETA = "tests/integracion";

const analizar = (codigo: string) => ts.createSourceFile("a.ts", codigo, ts.ScriptTarget.Latest, true);

/** Mira el árbol, no el texto: lo que diga un comentario no cuenta. */
function enciende(nodo: ts.Node): boolean {
  if (ts.isCallExpression(nodo)) {
    const llamada = nodo.expression;
    const nombre = ts.isPropertyAccessExpression(llamada) ? llamada.name : llamada;
    if (ts.isIdentifier(nombre) && ENCIENDEN.has(nombre.text)) return true;
  }
  // Con otro nombre al importar, la llamada no se reconocería.
  if (ts.isImportSpecifier(nodo) && nodo.propertyName && ENCIENDEN.has(nodo.propertyName.getText())) return true;
  if (ts.isStringLiteralLike(nodo) && (nodo.text.includes(PRINCIPAL) || COMANDO.test(nodo.text))) return true;
  if (ts.isArrayLiteralExpression(nodo)) {
    const textos = nodo.elements.map((e) => (ts.isStringLiteralLike(e) ? e.text : ""));
    if (COMANDO.test(textos.join(" "))) return true;
  }
  return ts.forEachChild(nodo, enciende) ?? false;
}

/** El apoyo importado y llamado en la primera sentencia tras los import: antes de conexiones, procesos y hooks. */
function llamaAlApoyoAlCargar(archivo: ts.SourceFile): boolean {
  const imports = archivo.statements.filter(ts.isImportDeclaration);
  const importado = imports.some((i) => {
    const nombrados = i.importClause?.namedBindings;
    return ts.isStringLiteral(i.moduleSpecifier) && /(^|\/)solo-en-ci$/.test(i.moduleSpecifier.text) &&
      !!nombrados && ts.isNamedImports(nombrados) && nombrados.elements.some((e) => e.getText() === APOYO);
  });
  // Un import del propio agente lo encendería antes que cualquier sentencia.
  const loImporta = imports.some((i) => (i.moduleSpecifier as ts.StringLiteral).text.includes(PRINCIPAL));
  const primera = archivo.statements.find((s) => !ts.isImportDeclaration(s));
  return importado && !loImporta && !!primera && ts.isExpressionStatement(primera) &&
    ts.isCallExpression(primera.expression) && primera.expression.expression.getText() === APOYO;
}

interface Revision {
  readonly enciende: boolean;
  /** Nulo: cumple. */
  readonly falta: string | null;
}

/** Analiza el archivo una sola vez. Un apoyo no enciende nada: quien lo use no se reconocería. */
function revisar(ruta: string, codigo: string): Revision {
  const archivo = analizar(codigo);
  if (!enciende(archivo)) return { enciende: false, falta: null };
  if (!ruta.endsWith(".test.ts")) return { enciende: true, falta: "un apoyo no puede encender el agente" };
  const falta = llamaAlApoyoAlCargar(archivo) ? null : "enciende el agente sin llamar al apoyo al cargar";
  return { enciende: true, falta };
}

const falta = (ruta: string, codigo: string) => revisar(ruta, codigo).falta;

describe("el apoyo", () => {
  test.each([
    {}, { GITHUB_ACTIONS: "false" }, { GITHUB_ACTIONS: "1" }, { VIGIA_PRUEBAS_CON_AGENTE: "" },
    { VIGIA_PRUEBAS_CON_AGENTE: "no" },
  ])("lanza con %j", (entorno) => {
    expect(() => exigirCiParaEncenderElAgente(entorno)).toThrow(/solo corre en el CI/);
  });

  test.each([{ GITHUB_ACTIONS: "true" }, { VIGIA_PRUEBAS_CON_AGENTE: "si" }])("deja pasar con %j", (entorno) => {
    expect(() => exigirCiParaEncenderElAgente(entorno)).not.toThrow();
  });
});

const IMPORTA = `import { ${APOYO} } from "./apoyo/solo-en-ci";\n`;
const ENCIENDE = `test("x", () => correrAgente({}));\n`;

describe("el recorrido reconoce lo que no cumple", () => {
  test.each([
    ["lo enciende sin llamarlo", ENCIENDE],
    ["arma los ciclos sin llamarlo", `const c = crearCiclos({});\n`],
    ["lanza el proceso sin llamarlo", `const A = ["src/agente/principal.ts"];\n`],
    ["lo arma sin llamarlo", `const a = crearAgente({});\n`],
    ["lo lanza con npm sin llamarlo", `spawn("npm", ["run", "agente"]);\n`],
    ["importa el arranque con otro nombre", `import { correrAgente as correr } from "x";\ncorrer({});\n`],
    ["solo lo importa", IMPORTA + ENCIENDE],
    ["solo lo nombra en un comentario", `${IMPORTA}// ${APOYO}();\n/* ${APOYO}(); */\n${ENCIENDE}`],
    ["lo llama dentro de un hook", `${IMPORTA}beforeAll(() => ${APOYO}());\n${ENCIENDE}`],
    ["lo llama tarde", `${IMPORTA}const db = conectar();\n${APOYO}();\n${ENCIENDE}`],
    ["llama a otro con ese nombre", `const ${APOYO} = () => {};\n${APOYO}();\n${ENCIENDE}`],
    ["importa el agente antes de preguntar", `${IMPORTA}import "@/agente/principal";\n${APOYO}();\n`],
  ])("%s", (_, codigo) => {
    expect(falta("a.test.ts", codigo)).not.toBeNull();
  });

  test("un apoyo que enciende el agente, aunque llame", () => {
    expect(falta("apoyo/a.ts", `${IMPORTA}${APOYO}();\nexport const f = () => correrAgente({});\n`)).not.toBeNull();
  });

  test.each([
    ["uno que llama al cargar", `${IMPORTA}${APOYO}();\n${ENCIENDE}`],
    ["uno que solo lo cuenta en un comentario", `// correrAgente( y src/agente/principal\ntest("x", () => {});\n`],
  ])("y deja pasar %s", (_, codigo) => {
    expect(falta("a.test.ts", codigo)).toBeNull();
  });
});

/** Recorre toda la carpeta: en una máquina lenta del CI puede pasar de los 5 s de omisión. */
const LIMITE_DEL_RECORRIDO_MS = 30_000;

test("toda prueba de integración que enciende el agente llama al apoyo al cargar", () => {
  const revisados = readdirSync(CARPETA, { recursive: true, encoding: "utf8" })
    .filter((ruta) => ruta.endsWith(".ts"))
    .map((ruta) => ({ ruta, ...revisar(ruta, readFileSync(join(CARPETA, ruta), "utf8")) }));

  // Sin ninguno, el recorrido no estaría mirando nada.
  expect(revisados.filter((r) => r.enciende).length).toBeGreaterThan(0);
  expect(revisados.filter((r) => r.falta).map((r) => `${r.ruta}: ${r.falta}`)).toEqual([]);
}, LIMITE_DEL_RECORRIDO_MS);
