/** Candado de la frontera: quién sale a la red, qué direcciones hay escritas y de dónde se importa. */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const PRODUCTO = fileURLToPath(new URL("../../..", import.meta.url));
const FUENTES = ["src/ia", "src/clasificador"];
const PRUEBAS = ["tests/unit/ia", "tests/unit/clasificador"];
const UNICO_CON_RED = "src/ia/local.ts";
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
const sinComentarios = (codigo: string) => codigo.replace(/\/\*[\s\S]*?\*\/|(?<![:\\])\/\/.*$/gm, "");

const usaRed = (codigo: string) => /\bfetch\b/.test(sinComentarios(codigo));

const direccionesAjenas = (texto: string) =>
  (texto.match(/(?<![\w.])(?:\d{1,3}\.){3}\d{1,3}(?!\w|\.\d)/g) ?? []).filter((d) => !EJEMPLOS.has(d));

const origenes = (codigo: string) =>
  [...sinComentarios(codigo).matchAll(/(?:\bfrom|\bimport|\brequire)\s*\(?\s*["'`]([^"'`]+)["'`]/g)].map((h) => h[1]!);

/** Otras salidas a la red, o a un proceso que la tenga. Con y sin `node:`. */
const MODULOS_DE_RED = new Set<string>([
  "node:http", "node:https", "http", "https", "node:http2", "node:net", "node:tls", "node:dgram",
  "undici", "axios", "node:child_process", "http2", "net", "tls", "dgram", "child_process",
]);
const importaRed = (codigo: string) => origenes(codigo).filter((o) => MODULOS_DE_RED.has(o.split("/")[0]!));

function importacionesAjenas(ruta: string, codigo: string): string[] {
  return origenes(codigo).filter((origen) => {
    if (/00[28]-2026/.test(origen)) return true;
    if (!origen.startsWith(".")) return false;
    return relative(PRODUCTO, resolve(PRODUCTO, dirname(ruta), origen)).startsWith("..");
  });
}

const fuentes = FUENTES.flatMap(archivos);
const todos = [...fuentes, ...PRUEBAS.flatMap(archivos)];

describe("solo local.ts sale a la red", () => {
  it("el detector ve una llamada y un alias, y no un comentario", () => {
    expect(usaRed("await fetch(url)")).toBe(true);
    expect(usaRed("const pedir = globalThis.fetch;")).toBe(true);
    expect(usaRed("// aquí no hay fetch\n/* ni fetch */")).toBe(false);
  });

  it("ningún otro archivo de src lo usa", () => {
    expect(fuentes).toContain(UNICO_CON_RED);
    expect(fuentes.filter((ruta) => ruta !== UNICO_CON_RED && usaRed(leer(ruta)))).toEqual([]);
  });
});

describe("sin otras salidas a la red", () => {
  it.each([
    "node:http", "node:https", "http", "https", "node:http2", "node:net", "node:tls", "node:dgram",
    "undici", "axios", "node:child_process", "http2", "net", "tls", "dgram", "child_process",
  ])("el detector ve %s con import, import() y require", (modulo) => {
    const usos = [
      `import x ${"from"} "${modulo}";`,
      `import "${modulo}";`,
      `await ${"import"}("${modulo}");`,
      `${"require"}('${modulo}');`,
    ];
    expect(usos.map((uso) => importaRed(uso))).toEqual(usos.map(() => [modulo]));
  });

  it("no confunde otros módulos ni un comentario", () => {
    expect(importaRed(`import a ${"from"} "node:crypto"; // ${"require"}("node:http")`)).toEqual([]);
  });

  it("ni src/ia ni src/clasificador las importan", () => {
    expect(fuentes.flatMap((ruta) => importaRed(leer(ruta)).map((o) => `${ruta}: ${o}`))).toEqual([]);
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
