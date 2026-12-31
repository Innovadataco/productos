/** Candado de la frontera: quién sale a la red, qué direcciones hay escritas y de dónde se importa. */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { destino, importaciones, literal, nodos } from "./apoyo/arbol";

const PRODUCTO = fileURLToPath(new URL("../../..", import.meta.url));
const FUENTES = ["src/ia", "src/clasificador"];
const PRUEBAS = ["tests/unit/ia", "tests/unit/clasificador"];
const UNICO_CON_RED = "src/ia/transporte.ts";
/** Valores de ejemplo y bordes de rango. Ninguno es la dirección de un equipo de verdad. */
const EJEMPLOS = new Set([
  "0.0.0.0", "8.8.8.8", "10.0.0.1", "11.0.0.1", "100.63.0.1", "100.64.0.1", "100.127.255.254",
  "100.128.0.1", "127.0.0.1", "127.255.255.254", "169.254.169.254", "172.15.0.1", "172.16.0.1",
  "172.31.255.254", "172.32.0.1", "192.167.0.1", "192.168.0.1", "192.169.0.1",
]);

function archivos(carpeta: string): string[] {
  const raiz = join(PRODUCTO, carpeta);
  if (!existsSync(raiz)) return [];
  return readdirSync(raiz, { recursive: true, encoding: "utf8" })
    .filter((nombre) => /\.(ts|tsx|json|mjs|js)$/.test(nombre))
    .map((nombre) => `${carpeta}/${nombre.split(sep).join("/")}`);
}
const leer = (ruta: string) => readFileSync(join(PRODUCTO, ruta), "utf8");
const SALIDAS_A_LA_RED: ReadonlySet<string> = new Set(["fetch", "WebSocket", "EventSource"]);

const usaRed = (codigo: string) =>
  nodos("x.ts", codigo).some(
    (n) =>
      (ts.isIdentifier(n) && SALIDAS_A_LA_RED.has(n.text)) ||
      (ts.isElementAccessExpression(n) && SALIDAS_A_LA_RED.has(literal(n.argumentExpression) ?? "")),
  );

const direccionesAjenas = (texto: string) =>
  (texto.match(/(?<![\w.])(?:\d{1,3}\.){3}\d{1,3}(?!\w|\.\d)/g) ?? []).filter((d) => !EJEMPLOS.has(d));

const origenes = (codigo: string) => importaciones("x.ts", codigo).flatMap((i) => i.origen ?? []);

/** Lista de lo que se PUEDE importar: lo propio y los módulos de Node que hoy se usan. */
const PERMITIDOS: ReadonlySet<string> = new Set(["node:crypto"]);
const PERMITIDOS_DEL_TRANSPORTE: ReadonlySet<string> = new Set(["node:http", "node:https"]);
const PERMITIDOS_EN_MEDIR: ReadonlySet<string> = new Set(["node:fs", "node:path", "node:url", "node:os", "node:crypto"]);

function noPermitidas(ruta: string, codigo: string): string[] {
  const porCarpeta = ruta.startsWith("src/clasificador/medir/") ? PERMITIDOS_EN_MEDIR : PERMITIDOS;
  const deNode = ruta === UNICO_CON_RED ? PERMITIDOS_DEL_TRANSPORTE : porCarpeta;
  return importaciones(ruta, codigo).flatMap(({ origen }) => {
    if (origen === undefined) return ["(armada en ejecución)"];
    const propio = destino(ruta, origen);
    const vale = propio === null ? deNode.has(origen) : /^src\/(?:(?:ia|clasificador)\/|errores$)/.test(propio);
    return vale ? [] : [origen];
  });
}

function importacionesAjenas(ruta: string, codigo: string): string[] {
  return origenes(codigo).filter((origen) => {
    if (/00[28]-2026/.test(origen)) return true;
    if (!origen.startsWith(".")) return false;
    return relative(PRODUCTO, resolve(PRODUCTO, dirname(ruta), origen)).startsWith("..");
  });
}

const fuentes = FUENTES.flatMap(archivos);
const todos = [...fuentes, ...PRUEBAS.flatMap(archivos)];

// Estos candados protegen contra descuidos, no contra quien quiera burlarlos.
describe("nadie usa fetch ni sockets del navegador", () => {
  it.each(["await fetch(url)", "const pedir = globalThis.fetch;", "new WebSocket(url);", "new EventSource(url);", 'const a = "/*"; fetch(url); const b = "*/";', 'globalThis["fetch"](url);'])(
    "el detector ve: %s",
    (codigo) => {
      expect(usaRed(codigo)).toBe(true);
    },
  );

  it("no confunde un comentario ni una cadena", () => {
    expect(usaRed('// fetch\n/* ni WebSocket */\nconst a = "fetch(url) en una cadena";')).toBe(false);
  });

  it("ningún archivo de src lo usa", () => {
    expect(fuentes).toContain(UNICO_CON_RED);
    expect(fuentes.filter((ruta) => usaRed(leer(ruta)))).toEqual([]);
  });
});

describe("solo las importaciones permitidas", () => {
  const de = (origen: string) => `import a ${"from"} "${origen}";`;

  it.each([
    de("node:http"), de("http"), de("node:net"), de("node:child_process"), de("undici"), de("axios"),
    de("server-only"), de("node:fs"), de("@/db/prisma"), de("../db/prisma"), de("@/erroresX"),
    `await ${"import"}("node:tls");`, `${"require"}("node:dgram");`, `await ${"import"}(nombre);`,
    `export * ${"from"} "node:http2";`,
  ])("fuera de la lista: %s", (codigo) => {
    expect(noPermitidas("src/ia/x.ts", codigo)).toHaveLength(1);
  });

  it.each([de("./contrato"), de("../errores"), de("@/errores"), de("@/clasificador/temas"), de("node:crypto")])(
    "en la lista: %s",
    (codigo) => {
      expect(noPermitidas("src/ia/x.ts", codigo)).toEqual([]);
    },
  );

  it.each(["node:http", "node:https"])("%s solo en transporte.ts", (modulo) => {
    expect(noPermitidas(UNICO_CON_RED, de(modulo))).toEqual([]);
    for (const otro of ["src/ia/local.ts", "src/ia/x.ts", "src/clasificador/x.ts", "src/clasificador/medir/x.ts"]) {
      expect(noPermitidas(otro, de(modulo))).toEqual([modulo]);
    }
  });

  it("transporte.ts no abre nada más", () => {
    for (const modulo of ["node:net", "node:tls", "node:http2", "undici"]) {
      expect(noPermitidas(UNICO_CON_RED, de(modulo))).toEqual([modulo]);
    }
  });

  it.each(["node:fs", "node:path", "node:url", "node:os", "node:crypto"])("en medir/ se admite %s", (modulo) => {
    expect(noPermitidas("src/clasificador/medir/x.ts", de(modulo))).toEqual([]);
  });

  it("ni src/ia ni src/clasificador importan otra cosa", () => {
    expect(fuentes.flatMap((ruta) => noPermitidas(ruta, leer(ruta)).map((o) => `${ruta}: ${o}`))).toEqual([]);
  });
});

describe("sin direcciones de verdad", () => {
  it("el detector ve una dirección que no está en la lista", () => {
    const ajena = [203, 0, 113, 7].join(".");
    expect(direccionesAjenas(`http://${ajena}:1 y ${ajena}.`)).toEqual([ajena, ajena]);
    expect(direccionesAjenas("10.0.0.1 versión 1.2.3")).toEqual([]);
  });

  it("ni en el código ni en las pruebas", () => {
    expect(todos.length).toBeGreaterThan(fuentes.length);
    expect(todos.flatMap((ruta) => direccionesAjenas(leer(ruta)).map((d) => `${ruta}: ${d}`))).toEqual([]);
  });
});

describe("nada se importa de 002 ni de 008", () => {
  it("el detector ve la ruta con nombre y la que sale del producto", () => {
    const de = (origen: string) => importacionesAjenas("src/ia/x.ts", `import a ${"from"} "${origen}";`);
    expect(de("../../../002-2026-PROTECCION-INFANTIL/src/lib/ai/defaults")).toHaveLength(1);
    expect(de("../../../otra-carpeta/x")).toHaveLength(1);
    expect(de("./contrato")).toEqual([]);
    expect(de("@/errores")).toEqual([]);
  });

  it("ni el código ni las pruebas", () => {
    expect(todos.flatMap((ruta) => importacionesAjenas(ruta, leer(ruta)))).toEqual([]);
  });
});
