/**
 * Lo que llega al navegador (los «use client» y todo lo que arrastran) solo importa de `src/pantallas/`,
 * `src/conexion/` y `src/acceso/contrato.ts`, y solo los paquetes de la lista. La vitrina importa además lo suyo.
 * Se sigue la cadena con el árbol de TypeScript; una importación solo de tipos no llega al navegador.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, test } from "vitest";
import { arbolDe, destino, importaciones, literal } from "../ia/apoyo/arbol";
import { PLAZO_DE_TODO_SRC_MS } from "../../apoyo/plazo";

const RAIZ = fileURLToPath(new URL("../../..", import.meta.url));
const PERMITIDO = /^src\/(pantallas\/|conexion\/|acceso\/contrato$)/;
/** Los únicos paquetes que pueden llegar al navegador. */
const PAQUETES = /^(react|react\/jsx-runtime|@simplewebauthn\/browser|geist\/font\/sans)$/;
const VITRINA = "src/app/vitrina/";
const SUFIJOS = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", "/index.ts", "/index.tsx"];
/** Estilos e imágenes: no importan nada. */
const SIN_CODIGO = /\.(css|svg|png|json|woff2?)$/;

type Fuentes = ReadonlyMap<string, string>;

function esRaizDeNavegador(ruta: string, texto: string): boolean {
  if (/^src\/instrumentation-client\.tsx?$/.test(ruta)) return true;
  return arbolDe(ruta, texto).statements.some((s) => ts.isExpressionStatement(s) && literal(s.expression) === "use client");
}

const permitido = (desde: string, hacia: string) =>
  PERMITIDO.test(hacia) || (desde.startsWith(VITRINA) && hacia.startsWith(VITRINA));

/** Las faltas de un archivo y lo que hay que seguir mirando. */
function revisar(f: Fuentes, ruta: string): { faltas: string[]; siguientes: string[] } {
  const faltas: string[] = [];
  const siguientes: string[] = [];
  for (const { origen, soloTipos } of importaciones(ruta, f.get(ruta)!)) {
    if (soloTipos) continue;
    const falta = (que: string) => faltas.push(`${ruta} → ${que}`);
    if (origen === undefined) {
      falta("(armada al ejecutar)");
      continue;
    }
    const hacia = destino(ruta, origen);
    if (hacia === null) {
      if (!PAQUETES.test(origen)) falta(origen);
      continue;
    }
    if (!permitido(ruta, hacia)) falta(hacia);
    const archivo = SUFIJOS.map((s) => hacia + s).find((a) => f.has(a));
    if (archivo) siguientes.push(archivo);
    else if (!SIN_CODIGO.test(hacia)) falta(`${hacia} (no se encuentra)`);
  }
  return { faltas, siguientes };
}

function delNavegador(f: Fuentes): string[] {
  const pendientes = [...f].filter(([ruta, texto]) => esRaizDeNavegador(ruta, texto)).map(([ruta]) => ruta);
  const vistos = new Set(pendientes);
  const faltas: string[] = [];
  for (let ruta = pendientes.pop(); ruta !== undefined; ruta = pendientes.pop()) {
    const visto = revisar(f, ruta);
    faltas.push(...visto.faltas);
    for (const siguiente of visto.siguientes.filter((s) => !vistos.has(s))) {
      vistos.add(siguiente);
      pendientes.push(siguiente);
    }
  }
  return faltas.sort();
}

const fuentes: Fuentes = new Map(
  readdirSync(join(RAIZ, "src"), { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && /\.(ts|tsx|js|jsx|mjs)$/.test(e.name))
    .map((e) => join(e.parentPath, e.name))
    .map((ruta) => [relative(RAIZ, ruta).split(sep).join("/"), readFileSync(ruta, "utf8")] as const),
);

/** Los casos inventados arman `from` aparte para que ningún candado los tome por importaciones de este archivo. */
const de = (origen: string, que = "{ x }") => `import ${que} ${"from"} "${origen}";`;
const cliente = (...lineas: string[]) => ['"use client";', ...lineas].join("\n");

describe("lo que llega al navegador", () => {
  test("el código real no trae nada del servidor", () => {
    expect([...fuentes].filter(([r, t]) => esRaizDeNavegador(r, t)).length).toBeGreaterThan(5);
    expect(delNavegador(fuentes)).toEqual([]);
  }, PLAZO_DE_TODO_SRC_MS);

  test.each([
    ["la base", de("@/db/prisma"), "src/db/prisma"],
    ["la configuración, relativa", de("../config/entorno"), "src/config/entorno"],
    ["otra parte de acceso", de("@/acceso/sesion"), "src/acceso/sesion"],
    ["server-only", 'import "server-only";', "server-only"],
    ["un paquete que no está en la lista", de("lodash"), "lodash"],
    ["prisma", de("@prisma/client"), "@prisma/client"],
    ["una importación dinámica", 'await import("@/db/prisma");', "src/db/prisma"],
    ["require", 'require("@/db/prisma");', "src/db/prisma"],
    ["una reexportación", `export * ${"from"} "@/db/prisma";`, "src/db/prisma"],
    ["una ruta armada", "await import(donde);", "(armada al ejecutar)"],
    ["la vitrina desde fuera", de("@/app/vitrina/x"), "src/app/vitrina/x"],
  ])("cae con %s", (_caso, linea, falta) => {
    const archivos = new Map([
      ["src/conexion/x.tsx", cliente(linea)],
      ["src/db/prisma.ts", ""],
      ["src/config/entorno.ts", ""],
      ["src/acceso/sesion.ts", ""],
      ["src/app/vitrina/x.ts", ""],
    ]);

    expect(delNavegador(archivos)).toEqual([`src/conexion/x.tsx → ${falta}`]);
  });

  test("cae al final de una cadena sin «use client», pasando por una reexportación y un import()", () => {
    const archivos = new Map([
      ["src/pantallas/x.tsx", cliente(de("./medio"))],
      ["src/pantallas/medio.ts", `export * ${"from"} "../conexion/otro";`],
      ["src/conexion/otro.ts", 'export const cargar = () => import("./hondo");'],
      ["src/conexion/hondo/index.ts", de("@/db/prisma")],
      ["src/db/prisma.ts", ""],
    ]);

    expect(delNavegador(archivos)).toEqual(["src/conexion/hondo/index.ts → src/db/prisma"]);
  });

  test("no marca el servidor, los tipos, los estilos, el contrato ni la vitrina entre sí", () => {
    const archivos = new Map([
      ["src/app/page.tsx", de("@/db/prisma")],
      ["src/app/vitrina/x.tsx", cliente(de("./y"))],
      ["src/app/vitrina/y.ts", de("@/acceso/contrato")],
      ["src/conexion/x.ts", cliente(de("@/acceso/sesion", "type { E }"), de("./x.module.css", "estilos"), de("react"))],
      ["src/acceso/contrato.ts", ""],
    ]);

    expect(delNavegador(archivos)).toEqual([]);
  });
});
