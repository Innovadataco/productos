/**
 * Candado de §2.2: en src/ no hay Server Actions, nadie lee `Host` ni `X-Forwarded-*` y nadie usa la dirección del
 * pedido. Cada forma se prueba con un archivo inventado; después se recorre el src/ real.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { problemasDeCabeceras, type Archivo } from "../../apoyo/cabeceras";

const RAIZ = fileURLToPath(new URL("../../..", import.meta.url));

/** Analiza todo src/ y crece con él; en el CI, con cobertura y otras pruebas a la vez, tarda unas diez veces más que solo. */
const PLAZO_DE_TODO_SRC_MS = 30_000;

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
  }, PLAZO_DE_TODO_SRC_MS);
});
