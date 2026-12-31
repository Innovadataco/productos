/**
 * Candado de solo lectura (regla dura 1 de AGENTS.md): el conector no puede publicar ni hablar con nadie
 * que no sea X. Va por lista de lo PERMITIDO: lo que no está aquí, falla. Cada regla se prueba también con
 * un archivo inventado que la viola.
 */
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, test } from "vitest";
import * as lecturas from "@/x/leer";
import { PERMISOS } from "@/x/permisos";
import { montarLector, hoja, recoger, usuario } from "./apoyo/leer-montaje";

const RAIZ = fileURLToPath(new URL("../../..", import.meta.url));
const TRANSPORTE = "src/x/transporte.ts";

type Fuente = { ruta: string; texto: string };

// Todo texto del código que lleve «/», con cada `${…}` escrito como {}.
const CON_BARRA: readonly string[] = [
  "/2/users/me",
  "/2/users/{}",
  "/2/users/{}/tweets",
  "/2/users/{}/mentions",
  "/2/tweets/search/recent",
  "/2/tweets/search/all",
  "/2/oauth2/token",
  "/2/oauth2/revoke",
  "https://api.x.com",
  "https://x.com/i/oauth2/authorize",
  "application/x-www-form-urlencoded",
];
// Textos con forma de ruta o de permiso que no se llaman ni se piden: solo valen enteros y en su archivo.
const IDENTIFICADORES: Readonly<Record<string, readonly string[]>> = {
  // Tipos de error de X: se comparan.
  "src/x/espera.ts": [
    "https://api.x.com/2/problems/usage-capped",
    "https://api.x.com/2/problems/credits-depleted",
    "https://api.x.com/2/problems/spend-cap-reached",
  ],
  // Clave de `Symbol.for` con la que Node inspecciona un objeto.
  "src/x/secreto.ts": ["nodejs.util.inspect.custom"],
};
// Las expresiones que dejan pasar una ruta en el transporte.
const EXPRESIONES_DE_RUTA: readonly string[] = [
  String.raw`/^\/2\/users\/me$/`,
  String.raw`/^\/2\/users\/[0-9]{1,19}(\/(tweets|mentions))?$/`,
  String.raw`/^\/2\/tweets\/search\/(recent|all)$/`,
];
const PERMISOS_DE_LECTURA: readonly string[] = ["tweet.read", "users.read", "offline.access"];
const IMPORTA: readonly RegExp[] = [/^node:crypto$/, /^@\/errores$/, /^@\/x\/[a-z-]+$/, /^\.\/[a-z-]+$/];
const PROHIBIDOS: readonly string[] = [
  "globalThis",
  "global",
  "window",
  "self",
  "require",
  "eval",
  "Function",
  "XMLHttpRequest",
  "WebSocket",
  "EventSource",
];

/** El texto de un literal o una plantilla, con cada `${…}` como {}; los comentarios no llegan aquí. */
function textoDe(n: ts.Node): string | null {
  if (ts.isStringLiteralLike(n)) return n.text;
  if (!ts.isTemplateExpression(n) && !ts.isTemplateLiteralTypeNode(n)) return null;
  return n.head.text + n.templateSpans.map((t) => `{}${t.literal.text}`).join("");
}

const dentroDe = (n: ts.Node, funcion: string): boolean =>
  ts.findAncestor(n, (a) => ts.isFunctionDeclaration(a) && a.name?.text === funcion) !== undefined;

function revisarTexto(n: ts.Node, texto: string, ruta: string): string[] {
  if (IDENTIFICADORES[ruta]?.includes(texto)) return [];
  const fallos: string[] = [];
  if (texto.includes("/") && !CON_BARRA.includes(texto)) fallos.push(`texto no permitido: ${texto}`);
  // Forma de permiso: palabras unidas por puntos. Los `*.fields` son parámetros de consulta.
  for (const palabra of texto.split(/[\s,]+/)) {
    const conForma = /^[a-z_]+(\.[a-z_]+)+$/i.test(palabra) && !palabra.endsWith(".fields");
    if (conForma && !PERMISOS_DE_LECTURA.includes(palabra)) fallos.push(`permiso no permitido: ${palabra}`);
  }
  if (/^(DELETE|PUT|PATCH|HEAD|OPTIONS)$/i.test(texto)) fallos.push(`método no permitido: ${texto}`);
  // Solo en mayúsculas: «post» es además un juego de nombres de X; un `method: "post"` lo ve `revisarMetodo`.
  if (texto === "POST" && !(ruta === TRANSPORTE && dentroDe(n, "enviarOAuth"))) {
    fallos.push("método no permitido: POST fuera de enviarOAuth");
  }
  if (texto === "fetch") fallos.push("fetch nombrado como texto");
  return fallos;
}

/** `method` solo se escribe como literal: nada de variables, abreviados ni asignaciones posteriores. */
function revisarMetodo(n: ts.Node): string[] {
  const esMethod = (nombre: ts.Node) => (ts.isIdentifier(nombre) || ts.isStringLiteral(nombre)) && nombre.text === "method";
  const variable = ts.isPropertyAssignment(n) && esMethod(n.name) && !/^"(GET|POST)"$/.test(n.initializer.getText());
  const abreviado = ts.isShorthandPropertyAssignment(n) && esMethod(n.name);
  const asignado =
    ts.isBinaryExpression(n) &&
    n.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
    ((ts.isPropertyAccessExpression(n.left) && esMethod(n.left.name)) ||
      (ts.isElementAccessExpression(n.left) && esMethod(n.left.argumentExpression)));
  return variable || abreviado || asignado ? [`método no permitido: ${n.getText()}`] : [];
}

/** El único `fetch` es el inyectado, y solo lo toca el transporte. */
function revisarNombre(n: ts.Identifier, ruta: string): string[] {
  if (PROHIBIDOS.includes(n.text)) return [`nombre no permitido: ${n.text}`];
  if (n.text !== "fetch") return [];
  const padre = n.parent;
  const declarado = ts.isPropertySignature(padre) && padre.name === n;
  const inyectado = ruta === TRANSPORTE && ts.isPropertyAccessExpression(padre) && padre.name === n;
  return declarado || inyectado ? [] : ["fetch que no es el inyectado en el transporte"];
}

function revisarImportacion(n: ts.Node): string[] {
  if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword) return ["importación dinámica"];
  if (ts.isImportEqualsDeclaration(n)) return ["importación no permitida: import ="];
  if (!ts.isImportDeclaration(n) && !ts.isExportDeclaration(n)) return [];
  const modulo = n.moduleSpecifier && textoDe(n.moduleSpecifier);
  if (modulo == null || IMPORTA.some((r) => r.test(modulo))) return [];
  return [`importación no permitida: ${modulo}`];
}

const esModulo = (n: ts.Node): boolean =>
  (ts.isImportDeclaration(n.parent) || ts.isExportDeclaration(n.parent)) && n.parent.moduleSpecifier === n;

function revisarNodo(n: ts.Node, ruta: string): string[] {
  const texto = textoDe(n);
  if (texto !== null) return esModulo(n) ? [] : revisarTexto(n, texto, ruta);
  if (ts.isIdentifier(n)) return revisarNombre(n, ruta);
  if (ts.isRegularExpressionLiteral(n)) {
    const deRuta = n.text.includes(String.raw`\/`);
    return deRuta && !EXPRESIONES_DE_RUTA.includes(n.text) ? [`expresión de ruta no permitida: ${n.text}`] : [];
  }
  return [...revisarImportacion(n), ...revisarMetodo(n)];
}

function problemas(fuentes: Fuente[]): string[] {
  return fuentes.flatMap(({ ruta, texto }) => {
    const fallos: string[] = [];
    const visitar = (n: ts.Node): void => {
      // `typeof globalThis.fetch` es solo un tipo: no llama a nada.
      if (ts.isTypeQueryNode(n)) return;
      fallos.push(...revisarNodo(n, ruta));
      // Los hijos de una plantilla también pueden traer literales.
      ts.forEachChild(n, visitar);
    };
    visitar(ts.createSourceFile(ruta, texto, ts.ScriptTarget.Latest, true));
    return fallos.map((f) => `${ruta}: ${f}`);
  });
}

function fuentesDe(carpeta: string): Fuente[] {
  const fuentes = readdirSync(carpeta, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && /\.[cm]?[tj]sx?$/.test(e.name))
    .map((e) => join(e.parentPath, e.name))
    .map((ruta) => ({ ruta: relative(RAIZ, ruta), texto: readFileSync(ruta, "utf8") }));
  if (fuentes.length === 0) throw new Error("el candado no encontró código que revisar");
  return fuentes;
}

describe("candado de solo lectura sobre el código real", () => {
  test("src/x/ cumple", () => {
    const fuentes = fuentesDe(join(RAIZ, "src/x"));
    expect(fuentes.map((f) => f.ruta)).toEqual(expect.arrayContaining([TRANSPORTE, "src/x/leer.ts"]));
    expect(problemas(fuentes)).toEqual([]);
    expect(PERMISOS).toEqual(PERMISOS_DE_LECTURA);
  });

  test("falla si no encuentra nada que revisar", () => {
    const vacia = mkdtempSync(join(tmpdir(), "candado-"));
    try {
      expect(() => fuentesDe(vacia)).toThrow(/no encontró/);
    } finally {
      rmSync(vacia, { recursive: true });
    }
  });
});

describe("candado de solo lectura: cada violación se ve", () => {
  const OTRO = "src/x/inventado.ts";
  test.each<[string, string, RegExp]>([
    [OTRO, 'export const s = "tweet.read tweet.write";', /permiso no permitido: tweet\.write/],
    [OTRO, 'export const s = ["dm.read"];', /permiso no permitido: dm\.read/],
    [OTRO, 'export const s = "users.email";', /permiso no permitido: users\.email/],
    [OTRO, "export const s = `tweet.moderate.write ${1}`;", /permiso no permitido/],
    [TRANSPORTE, 'export const o = { method: "DELETE" };', /método no permitido/],
    [OTRO, 'export const o = { method: "post" };', /método no permitido/],
    ["src/x/oauth.ts", 'export const t = "https://api.x.com/2/problems/usage-capped";', /texto no permitido/],
    [TRANSPORTE, 'const m = "PUT"; export const o = { method: m };', /método no permitido/],
    [TRANSPORTE, 'export function f(method: string) { return { method }; }', /método no permitido/],
    [TRANSPORTE, 'export const f = (p: { method: string }) => { p.method = "GET"; };', /método no permitido/],
    [OTRO, 'export const o = { method: "POST", ruta: "/2/oauth2/token" };', /POST fuera de enviarOAuth/],
    [TRANSPORTE, 'export function enviarLectura() { return { method: "POST" }; }', /POST fuera de enviarOAuth/],
    [OTRO, 'export const p = { ruta: "/2/tweets", method: "POST" };', /texto no permitido: \/2\/tweets/],
    [OTRO, "export const r = (id: string) => `/2/users/${id}/likes`;", /texto no permitido/],
    [OTRO, "export type R = `/2/users/${string}/following`;", /texto no permitido/],
    [OTRO, 'export const r = "/2/" + "tweets";', /texto no permitido: \/2\//],
    [TRANSPORTE, "export const r = [/^\\/2\\/tweets$/];", /expresión de ruta no permitida/],
    [OTRO, 'export const u = "https://otro.example";', /texto no permitido: https:\/\/otro\.example/],
    [OTRO, 'export const u = "https://api.x.com.otro.example/2/users/me";', /texto no permitido/],
    [OTRO, 'export const h = "otro.example";', /permiso no permitido: otro\.example/],
    [OTRO, 'export const u = "https://api.twitter.com/2/problems/usage-capped";', /texto no permitido/],
    [OTRO, 'export const f = () => fetch("x");', /fetch/],
    [OTRO, "export const f = globalThis.fetch;", /globalThis/],
    [OTRO, 'export const f = globalThis["fe" + "tch"];', /globalThis/],
    [OTRO, "export const f = (d: { fetch: () => void }) => d.fetch();", /fetch/],
    [TRANSPORTE, 'export const f = (u: string) => fetch(u);', /fetch/],
    [TRANSPORTE, "const { fetch: f } = d; export { f };", /fetch/],
    [OTRO, 'export const f = (d: Record<string, () => void>) => d["fetch"]!();', /fetch/],
    [OTRO, 'import http from "node:http";', /importación no permitida: node:http/],
    [OTRO, 'import { request } from "node:https";', /importación no permitida/],
    [OTRO, 'import net from "net";', /importación no permitida/],
    [OTRO, 'import axios from "axios";', /importación no permitida/],
    [OTRO, 'export { request } from "undici";', /importación no permitida/],
    [OTRO, 'export const f = () => import("undici");', /importación dinámica/],
    [OTRO, 'const h = require("node:http");', /require/],
    [OTRO, 'import x from "../db/prisma";', /importación no permitida/],
  ])("en %s ve: %s", (ruta, texto, motivo) => {
    expect(problemas([{ ruta, texto }])).toEqual(expect.arrayContaining([expect.stringMatching(motivo)]));
  });

  test.each<[string, string]>([
    [OTRO, "// method: \"DELETE\" en /2/tweets con fetch() y tweet.write: solo un comentario\nexport const a = 1;"],
    [TRANSPORTE, 'export function enviarOAuth() { return { method: "POST" }; }'],
    [TRANSPORTE, "export interface D { readonly fetch: typeof globalThis.fetch; }"],
    [TRANSPORTE, "export const f = (d: D) => d.fetch;"],
    ["src/x/espera.ts", 'export const t = ["https://api.x.com/2/problems/usage-capped"];'],
    [OTRO, 'export const c = { "tweet.fields": "a", "user.fields": "b" };'],
  ])("en %s admite: %s", (ruta, texto) => {
    expect(problemas([{ ruta, texto }])).toEqual([]);
  });
});

describe("candado de solo lectura en marcha", () => {
  test("todos los lectores juntos solo hacen GET a las rutas permitidas", async () => {
    const x = montarLector([
      { cuerpo: { data: usuario } },
      { cuerpo: { data: usuario } },
      ...Array.from({ length: 4 }, () => hoja(["1"])),
    ], { cuentaPropia: { id: "200" } });
    await lecturas.quienEntro(x.lector);
    await lecturas.leerPerfilDe(x.lector, "200", "propio");
    await recoger(lecturas.publicacionesPropias(x.lector, "200"));
    await recoger(lecturas.menciones(x.lector, "200"));
    await recoger(lecturas.conversacion(x.lector, "90", "reciente", "menciones"));
    await recoger(lecturas.conversacion(x.lector, "90", "completa", "menciones"));

    expect(x.rechazadas).toEqual([]);
    expect(x.peticiones.map((p) => `${p.metodo} ${p.url.origin}${p.url.pathname}`)).toEqual(
      [
        "/2/users/me",
        "/2/users/200",
        "/2/users/200/tweets",
        "/2/users/200/mentions",
        "/2/tweets/search/recent",
        "/2/tweets/search/all",
      ].map((ruta) => `GET https://api.x.com${ruta}`),
    );
    expect(x.peticiones.every((p) => p.cuerpo === null)).toBe(true);
  });

  test("un lector nuevo obliga a sumarlo a la prueba de arriba", () => {
    expect(Object.keys(lecturas).sort()).toEqual(
      ["conversacion", "leerPerfilDe", "menciones", "publicacionesPropias", "quienEntro"].sort(),
    );
  });
});
