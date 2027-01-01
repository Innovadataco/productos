/**
 * Candados del clasificador: una sola puerta de salida al modelo, nada de él en el navegador, sin conocer al proveedor
 * concreto y sin escribir en registros. Cada detector se prueba también con un archivo inventado que lo viola.
 * Protegen contra descuidos, no contra quien quiera burlarlos.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, test } from "vitest";
import { arbolDe, destino, importacion, literal, nodos, nombreDe } from "../ia/apoyo/arbol";
import { PLAZO_DE_TODO_SRC_MS } from "../../apoyo/plazo";

const RAIZ = fileURLToPath(new URL("../../..", import.meta.url));
const PUERTA = "src/clasificador/clasificador.ts";
/** La única excepción: el comando de medir imprime sus cifras desde aquí. */
const IMPRIME_CIFRAS = "src/clasificador/medir/principal.ts";
const SALIDAS: ReadonlySet<string> = new Set(["console", "stdout", "stderr", "writeSync", "emitWarning"]);

/** Ruta relativa al producto → texto. */
type Fuentes = ReadonlyMap<string, string>;

const enClasificadorOIa = /^src\/(?:ia|clasificador)(?:\/|$)/;

function destinos(ruta: string, texto: string, conTipos: boolean): string[] {
  return nodos(ruta, texto).flatMap((nodo) => {
    const hallada = importacion(nodo);
    if (!hallada?.origen || (!conTipos && hallada.soloTipos)) return [];
    const a = destino(ruta, hallada.origen);
    return a ? [a] : [];
  });
}

/** Cualquier forma de hacerse con `pedir`, no solo llamarlo: acceso, desestructuración o reasignación. */
function tomaPedir(nodo: ts.Node): boolean {
  if (ts.isPropertyAccessExpression(nodo)) return nodo.name.text === "pedir";
  if (ts.isElementAccessExpression(nodo)) return literal(nodo.argumentExpression) === "pedir";
  if (ts.isBindingElement(nodo)) return nombreDe(nodo.propertyName ?? nodo.name) === "pedir";
  if (!ts.isBinaryExpression(nodo) || nodo.operatorToken.kind !== ts.SyntaxKind.EqualsToken) return false;
  return ts.isObjectLiteralExpression(nodo.left) && nodo.left.properties.some((p) => nombreDe(p.name) === "pedir");
}

const llamadasAPedir = (f: Fuentes): string[] =>
  [...f].filter(([ruta, texto]) => nodos(ruta, texto).some(tomaPedir)).map(([ruta]) => ruta);

function esDeNavegador(ruta: string, texto: string): boolean {
  return arbolDe(ruta, texto).statements.some((s) => ts.isExpressionStatement(s) && literal(s.expression) === "use client");
}

const SUFIJOS = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", "/index.ts", "/index.tsx"];

/** Recorre lo que el archivo arrastra consigo, directa o indirectamente. */
function alcanzados(f: Fuentes, desde: string): string[] {
  const vistos = new Set([desde]);
  const pendientes = [desde];
  const prohibidos = new Set<string>();
  for (let ruta = pendientes.pop(); ruta !== undefined; ruta = pendientes.pop()) {
    for (const a of destinos(ruta, f.get(ruta) ?? "", false)) {
      if (enClasificadorOIa.test(a)) prohibidos.add(a);
      const siguiente = SUFIJOS.map((s) => `${a}${s}`).find((c) => f.has(c));
      if (siguiente && !vistos.has(siguiente) && !enClasificadorOIa.test(a)) {
        vistos.add(siguiente);
        pendientes.push(siguiente);
      }
    }
  }
  return [...prohibidos];
}

const delNavegador = (f: Fuentes): string[] =>
  [...f]
    .filter(([ruta, texto]) => esDeNavegador(ruta, texto))
    .flatMap(([ruta]) => alcanzados(f, ruta).map((a) => `${ruta} → ${a}`));

const proveedorConcreto = (f: Fuentes): string[] =>
  [...f]
    .filter(([ruta]) => ruta.startsWith("src/clasificador/"))
    .flatMap(([ruta, texto]) =>
      destinos(ruta, texto, true)
        .filter((a) => /^src\/ia\/(?:local|config)$/.test(a))
        .map((a) => `${ruta} → ${a}`),
    );

function esEscritura(nodo: ts.Node): boolean {
  if (ts.isIdentifier(nodo)) return SALIDAS.has(nodo.text);
  return ts.isElementAccessExpression(nodo) && SALIDAS.has(literal(nodo.argumentExpression) ?? "");
}

const escrituras = (f: Fuentes): string[] =>
  [...f]
    .filter(([ruta]) => enClasificadorOIa.test(ruta))
    .flatMap(([ruta, texto]) => [
      ...(ruta === IMPRIME_CIFRAS ? [] : nodos(ruta, texto).filter(esEscritura)).map((n) => `${ruta}: ${n.getText()}`),
      ...destinos(ruta, texto, true)
        .filter((a) => /^src\/registro(?:\/|$)/.test(a))
        .map((a) => `${ruta} → ${a}`),
    ]);

function fuentesDeSrc(): Fuentes {
  return new Map(
    readdirSync(join(RAIZ, "src"), { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile() && /\.(?:ts|tsx|js|jsx|mjs)$/.test(e.name))
      .map((e) => join(e.parentPath, e.name))
      .map((ruta) => [relative(RAIZ, ruta).split(sep).join("/"), readFileSync(ruta, "utf8")]),
  );
}

// Se arma así para que el candado de `src/ia` no lea estos ejemplos como importaciones de este archivo.
const de = (origen: string, que = "a") => `import ${que} ${"from"} "${origen}";`;
const inventadas = (archivos: Record<string, string>): Fuentes => new Map(Object.entries(archivos));
const fuentes = fuentesDeSrc();

describe("el modelo se llama desde un solo sitio", () => {
  test("en src/ solo clasificador.ts llama a `.pedir(`", () => {
    expect(llamadasAPedir(fuentes)).toEqual([PUERTA]);
  }, PLAZO_DE_TODO_SRC_MS);

  test.each([
    "await proveedor.pedir(p, s);",
    "await proveedor?.pedir(p, s);",
    'await proveedor["pedir"](p, s);',
    "await d.proveedor\n  .pedir(p, s);",
    "const { pedir } = proveedor;",
    "const { pedir: enviar } = d.proveedor;",
    'const { "pedir": enviar } = proveedor;',
    "const enviar = proveedor.pedir;",
    'const enviar = proveedor["pedir"];',
    "({ pedir } = proveedor);",
    "({ pedir: enviar } = proveedor);",
    "function f({ pedir }: Proveedor) {}",
  ])("ve la llamada en: %s", (codigo) => {
    expect(llamadasAPedir(inventadas({ "src/app/x.ts": codigo }))).toEqual(["src/app/x.ts"]);
  });

  test("no confunde la definición, otro nombre ni un comentario", () => {
    const codigo = "const p = { async pedir() {} }; pedirRed(url); type P = Proveedor['pedir']; function t(pedir: typeof fetch) { pedir(url); } // proveedor.pedir(x)";
    expect(llamadasAPedir(inventadas({ "src/app/x.ts": codigo }))).toEqual([]);
  });
});

describe("nada del modelo llega al navegador", () => {
  test("ningún archivo «use client» alcanza src/ia ni src/clasificador", () => {
    expect(delNavegador(fuentes)).toEqual([]);
  }, PLAZO_DE_TODO_SRC_MS);

  test.each([
    ["directa", { "src/app/x.tsx": `"use client";\n${de("@/ia/fallos")}` }, "src/ia/fallos"],
    ["relativa", { "src/app/x.tsx": `'use client'\n${de("../clasificador/temas")}` }, "src/clasificador/temas"],
    ["con import()", { "src/app/x.tsx": `"use client";\nawait import("@/ia/local");` }, "src/ia/local"],
    ["con require", { "src/app/x.tsx": `"use client";\nrequire("@/ia/local");` }, "src/ia/local"],
    [
      "indirecta y con reexportación",
      {
        "src/app/x.tsx": `"use client";\n${de("./medio")}`,
        "src/app/medio.ts": `export * ${"from"} "@/lib";`,
        "src/lib/index.ts": de("@/clasificador/esquema", "{ esquemaDe }"),
      },
      "src/clasificador/esquema",
    ],
  ])("ve la importación %s", (_como, archivos, destino) => {
    expect(delNavegador(inventadas(archivos))).toEqual([`src/app/x.tsx → ${destino}`]);
  });

  test("no marca un archivo de servidor, una importación solo de tipos ni un ciclo", () => {
    const archivos = {
      "src/app/servidor.ts": de("@/ia/local"),
      "src/app/x.tsx": `"use client";\n${de("@/clasificador/etiquetas", "type { Postura }")}\n${de("./y")}`,
      "src/app/y.ts": `${de("./x")}\nexport type { Resultado } ${"from"} "@/clasificador/clasificador";`,
    };
    expect(delNavegador(inventadas(archivos))).toEqual([]);
  });
});

describe("el clasificador no conoce al proveedor concreto", () => {
  test("src/clasificador no importa src/ia/local ni src/ia/config", () => {
    expect(proveedorConcreto(fuentes)).toEqual([]);
  });

  test.each([
    de("@/ia/local"),
    de("@/ia/config", "type { ConfigIa }"),
    de("../ia/local.ts"),
    `await import("@/ia/config");`,
  ])("ve la violación: %s", (codigo) => {
    expect(proveedorConcreto(inventadas({ "src/clasificador/x.ts": codigo }))).toHaveLength(1);
  });

  test("admite el contrato, y fuera del clasificador no aplica", () => {
    const archivos = { "src/clasificador/x.ts": de("@/ia/contrato"), "src/agente/x.ts": de("@/ia/local") };
    expect(proveedorConcreto(inventadas(archivos))).toEqual([]);
  });
});

describe("ni src/ia ni src/clasificador escriben en registros", () => {
  test("sin console, sin la salida del proceso y sin el registro", () => {
    expect([...fuentes.keys()]).toContain(PUERTA);
    expect(escrituras(fuentes)).toEqual([]);
  });

  test.each([
    "console.log(texto);",
    "const { error } = console;",
    "process.stdout.write(texto);",
    "process.stderr.write(texto);",
    "const { stdout } = process;",
    "stderr.write(texto);",
    "writeSync(1, texto);",
    "fs.writeSync(2, texto);",
    "process.emitWarning(texto);",
    'process["stdout"].write(texto);',
    de("@/registro/log", "{ crearRegistro }"),
    de("../registro/log"),
  ])("ve la violación: %s", (codigo) => {
    for (const ruta of ["src/clasificador/x.ts", "src/ia/x.ts"]) {
      expect(escrituras(inventadas({ [ruta]: codigo }))).not.toEqual([]);
    }
  });

  // La única excepción: el comando de medir imprime sus cifras desde su punto de entrada.
  test("admite la salida en medir/principal.ts y en ningún otro archivo de medir/", () => {
    const codigo = "process.stdout.write(cifras); console.log(cifras);";
    expect(escrituras(inventadas({ "src/clasificador/medir/principal.ts": codigo }))).toEqual([]);
    expect(escrituras(inventadas({ "src/clasificador/medir/informe.ts": codigo }))).not.toEqual([]);
  });

  test("no marca un comentario, ni lo de otras carpetas", () => {
    const archivos = { "src/ia/x.ts": "// console.log\n/* process.stdout */", "src/agente/x.ts": "console.log(1);" };
    expect(escrituras(inventadas(archivos))).toEqual([]);
  });
});
