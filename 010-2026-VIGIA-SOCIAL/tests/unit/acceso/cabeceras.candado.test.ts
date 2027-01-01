/**
 * Candado de §2.2: en src/ no hay Server Actions, nadie lee `Host` ni `X-Forwarded-*` y nadie usa la dirección del
 * pedido. Cada forma se prueba con un archivo inventado; después se recorre el src/ real.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { problemasDeCabeceras, problemasDelLectorDeConsulta, type Archivo } from "../../apoyo/cabeceras";
import { problemasDeCaminoUnico } from "../../apoyo/camino-unico";
import { PLAZO_DE_TODO_SRC_MS } from "../../apoyo/plazo";

const RAIZ = fileURLToPath(new URL("../../..", import.meta.url));

const revisar = (contenido: string, ruta = "src/app/x.ts") => problemasDeCabeceras([{ ruta, contenido }]);

const SERVER_ACTION = /Server Action/;
const CABECERA = /ni Host ni X-Forwarded/;
const DIRECCION = /dirección del pedido/;

type Caso = [forma: string, contenido: string, motivo: RegExp];

describe("lo prohibido", () => {
  test.each<Caso>([
    ["use server en el archivo", '"use server";\nexport async function a() {}', SERVER_ACTION],
    ["use server en una función", 'export async function a() { "use server"; }', SERVER_ACTION],
    ["headers.get de host", 'const h = request.headers.get("host");', CABECERA],
    ["con mayúsculas", 'const h = cabeceras.get("Host");', CABECERA],
    ["x-forwarded-host", 'const h = lista.get("x-forwarded-host");', CABECERA],
    ["X-Forwarded-Proto", 'const h = lista.get("X-Forwarded-Proto");', CABECERA],
    ["x-forwarded-for con corchetes", 'const h = req.headers["x-forwarded-for"];', CABECERA],
    ["forwarded", 'const h = lista.get("Forwarded");', CABECERA],
    ["armada con plantilla", "const h = lista.get(`x-forwarded-${parte}`);", CABECERA],
    ["headers.host", "const h = req.headers.host;", CABECERA],
    ["headers?.host", "const h = req.headers?.host;", CABECERA],
    ["(await headers()).host", "const h = (await headers()).host;", CABECERA],
    ["desestructurar host", "const { host } = request.headers;", CABECERA],
    ["desestructurar con alias", "const { host: h } = req.headers;", CABECERA],
    ["request.url", "const u = new URL(request.url);", DIRECCION],
    ["req.url", "const u = req.url;", DIRECCION],
    ["request?.url", "const u = request?.url;", DIRECCION],
    ["request['url']", 'const u = request["url"];', DIRECCION],
    ["un Request con otro nombre", "function a(entrante: Request) { return entrante.url; }", DIRECCION],
    ["un NextRequest con otro nombre", "const a = (r: NextRequest) => r.url;", DIRECCION],
    ["el primer parámetro de GET", "export function GET(r) { return r.url; }", DIRECCION],
    ["el primer parámetro de un POST en flecha", "export const POST = async (r) => r.url;", DIRECCION],
    ["clone().url", "const u = request.clone().url;", DIRECCION],
    ["evento.request.url", "const u = evento.request.url;", DIRECCION],
    ["request!.url con as", "const u = (request! as Request).url;", DIRECCION],
    ["desestructurar url", "const { url } = request;", DIRECCION],
    ["desestructurar en el parámetro", "export function a({ url }: Request) { return url; }", DIRECCION],
    ["nextUrl", "const o = pedido.nextUrl.origin;", DIRECCION],
    ["nextUrl con corchetes", 'const o = pedido["nextUrl"];', DIRECCION],
    ["desestructurar nextUrl", "const { nextUrl } = pedido;", DIRECCION],
  ])("ve %s", (_forma, contenido, motivo) => {
    expect(revisar(contenido)).toEqual([
      { ruta: "src/app/x.ts", linea: expect.any(Number), motivo: expect.stringMatching(motivo) },
    ]);
  });
});

describe("lo que no es un problema", () => {
  test.each([
    ["comentarios", '// "use server", request.url, host y x-forwarded-host\nexport const a = 1;'],
    ["use client", '"use client";'],
    ["use server como dato", 'const texto = "use server";'],
    ["import.meta.url", "const u = import.meta.url;"],
    ["url de otra cosa", "const u = respuesta.url; const { url } = opciones;"],
    ["host de una dirección propia", "const h = new URL(origen).host; const { host } = new URL(origen);"],
    ["otras cabeceras", 'request.headers.get("origin"); request.headers.get("cookie");'],
    ["palabras parecidas", 'const a = "localhost"; const b = "hosts"; const c = "el host no sirve";'],
  ])("admite %s", (_caso, contenido) => {
    expect(revisar(contenido)).toEqual([]);
  });

  test("solo mira src/", () => {
    expect(revisar("const u = request.url;", "tests/x.ts")).toEqual([]);
  });

  test("da la línea", () => {
    expect(revisar("const a = 1;\nconst u = request.url;")[0]?.linea).toBe(2);
  });
});

describe("la consulta del retorno de X", () => {
  const LECTOR = "src/conexion-x/consulta-del-pedido.ts";
  const SOLO =
    "export function consultaDe(request: Request): URLSearchParams {\n  return new URL(request.url).searchParams;\n}";
  const SERVIDOR = { ruta: "src/conexion-x/servidor.ts", contenido: 'import { consultaDe } from "./consulta-del-pedido";' };
  const juzgar = (contenido: string, otros: readonly Archivo[] = [SERVIDOR]) =>
    problemasDelLectorDeConsulta([{ ruta: LECTOR, contenido }, ...otros]);

  test("su archivo puede leer la consulta, y solo lo importa el servidor", () => {
    const conNota = `/** Nota. */\n${SOLO}`;
    expect(juzgar(conNota)).toEqual([]);
    expect(revisar(conNota, LECTOR)).toEqual([]);
  });

  test.each([["src/app/x.ts"], ["src/conexion-x/servidor.ts"]])("%s no puede leerla por su cuenta", (ruta) => {
    expect(revisar(SOLO, ruta)).toHaveLength(1);
  });

  test("cae si el archivo no existe", () => {
    expect(problemasDelLectorDeConsulta([SERVIDOR])).toHaveLength(1);
  });

  test.each([
    ["una importación", `import "server-only";\n${SOLO}`],
    ["otra declaración", `${SOLO}\nconst otra = 1;`],
    ["otra exportación", `${SOLO}\nexport default consultaDe;`],
    ["otra sentencia dentro", SOLO.replace("{\n", "{\n  anotar(request);\n")],
    ["sin exportar", SOLO.replace("export ", "")],
    ["por omisión", SOLO.replace("export ", "export default ")],
    ["asíncrona", SOLO.replace("export ", "export async ")],
    ["un segundo parámetro", SOLO.replace("Request)", "Request, otro: string)")],
    ["un valor por omisión", SOLO.replace("request: Request", "request: Request = anterior(request)")],
    ["otro nombre de parámetro", SOLO.replaceAll("request", "r")],
    ["el parámetro con otro nombre y leyendo otra cosa", SOLO.replace("request: Request", "pedido: Request")],
    ["una sentencia después de la lectura", SOLO.replace("searchParams;\n", "searchParams;\n  anotar(request);\n")],
    ["el origen", SOLO.replace("searchParams;", "origin;")],
    ["la dirección entera", SOLO.replace(".searchParams;", ";")],
    ["como base de otra", SOLO.replace("new URL(request.url)", 'new URL("/x", request.url)')],
    ["nextUrl", SOLO.replace("new URL(request.url)", "request.nextUrl")],
    ["una constante en su lugar", "export const consultaDe = 1;"],
  ])("cae con %s", (_caso, contenido) => {
    expect(juzgar(contenido).length).toBeGreaterThan(0);
  });

  test.each([
    ["con alias", "src/app/x.ts", 'import { consultaDe } from "@/conexion-x/consulta-del-pedido";'],
    ["con ruta relativa", "src/conexion-x/volver.ts", 'import { consultaDe } from "./consulta-del-pedido";'],
    ["con extensión", "src/app/x.ts", 'import { consultaDe } from "../conexion-x/consulta-del-pedido.js";'],
    ["entero", "src/app/x.ts", 'import * as c from "@/conexion-x/consulta-del-pedido";'],
    ["dinámico", "src/app/x.ts", 'const c = await import("@/conexion-x/consulta-del-pedido");'],
    ["con require", "src/app/x.ts", 'const c = require("@/conexion-x/consulta-del-pedido");'],
    ["reexportado por otro", "src/app/x.ts", 'export { consultaDe } from "@/conexion-x/consulta-del-pedido";'],
    ["reexportado entero", SERVIDOR.ruta, 'export * from "./consulta-del-pedido";'],
    ["reexportado por el servidor", SERVIDOR.ruta, 'export { consultaDe } from "./consulta-del-pedido";'],
  ])("cae si alguien lo trae %s", (_caso, ruta, contenido) => {
    expect(juzgar(SOLO, [{ ruta, contenido }])).toHaveLength(1);
  });

  test("el servidor tampoco puede volver a sacarla", () => {
    const contenido = 'import { consultaDe } from "./consulta-del-pedido";\nexport { consultaDe };';
    expect(problemasDeCaminoUnico([{ ruta: SERVIDOR.ruta, contenido }])).toHaveLength(1);
  });
});

describe("el src/ real", () => {
  const archivos: Archivo[] = readdirSync(join(RAIZ, "src"), { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && /\.(?:ts|tsx|js|jsx|mjs|cjs|mts|cts)$/.test(e.name))
    .map((e) => join(e.parentPath, e.name))
    .map((ruta) => ({ ruta: relative(RAIZ, ruta), contenido: readFileSync(ruta, "utf8") }));

  test("lo recorre", () => {
    expect(archivos.map((a) => a.ruta)).toEqual(expect.arrayContaining(["src/acceso/pedido.ts"]));
  });

  test("no tiene nada de lo prohibido", () => {
    expect(problemasDeCabeceras(archivos)).toEqual([]);
    expect(problemasDelLectorDeConsulta(archivos)).toEqual([]);
  }, PLAZO_DE_TODO_SRC_MS);
});
