// Candados de la pantalla /dividendos, sobre el árbol real de src/app/dividendos (como los de /edicion):
//  1. La página llama `await exigirDueno()` ANTES de leer (la familia recibe 404) y nunca se conforma con `exigirSesion`.
//  2. Sin JavaScript de cliente: ningún "use client", ni Server Actions, ni HTML crudo, ni script, botón, formulario o fetch.
//  3. Solo `datos.ts` toca la base (y lleva "server-only"); los componentes solo pintan lo que reciben; nadie escribe.
//  4. El menú: «Dividendos» es solo del dueño (el mecanismo de «Configuración»).
// Cada regla tiene su control positivo con fuentes inventadas.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { SECCIONES, seccionesVisibles } from "@/app/tablero/secciones";

const RAIZ = new URL("../../../", import.meta.url).pathname;
const DIR = join(RAIZ, "src", "app", "dividendos");
const leer = (r: string) => readFileSync(r, "utf8");
const rel = (r: string) => relative(DIR, r);

function archivos(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((n) => {
    const ruta = join(dir, n);
    return statSync(ruta).isDirectory() ? archivos(ruta) : /\.(ts|tsx)$/.test(n) ? [ruta] : [];
  });
}

/** La página llama exigirDueno ANTES de leer y no usa exigirSesion. */
export function violacionesDePagina(t: string): string[] {
  const dueno = t.search(/await\s+exigirDueno\s*\(\s*\)/);
  const lectura = t.search(/datosDividendos\s*\(/);
  return [
    ...(dueno < 0 ? ["no llama await exigirDueno()"] : []),
    ...(dueno >= 0 && lectura >= 0 && lectura < dueno ? ["lee antes de exigir al dueño"] : []),
    ...(/\bexigirSesion\b/.test(t) ? ["usa exigirSesion"] : []),
    ...(/export\s+const\s+dynamic\s*=\s*["']force-dynamic["']/.test(t) ? [] : ["no es force-dynamic"]),
  ];
}

const PROHIBIDO_EN_PANTALLA = /^\s*["']use client["']|["']use server["']|dangerouslySetInnerHTML|<script\b|<button\b|<form\b|<input\b|\bfetch\s*\(|\buseState\b|\buseEffect\b/m;
const ESCRIBE = /\$executeRaw|\$queryRawUnsafe|\.\s*(create|createMany|update|updateMany|upsert|delete|deleteMany)\s*\(/;
const TOCA_LA_BASE = /@\/lib\/db|@prisma\/client|PrismaClient|\bdb\./;

describe("controles positivos", () => {
  it("la página sin exigirDueno, leyendo antes, con exigirSesion o sin force-dynamic se detecta", () => {
    expect(violacionesDePagina("export default async function P() { await datosDividendos(db, h, c); }")).toEqual(expect.arrayContaining(["no llama await exigirDueno()", "no es force-dynamic"]));
    expect(violacionesDePagina('export const dynamic = "force-dynamic"; async function P() { await datosDividendos(); await exigirDueno(); }')).toContain("lee antes de exigir al dueño");
    expect(violacionesDePagina('export const dynamic = "force-dynamic"; async function P() { await exigirSesion(); await exigirDueno(); }')).toContain("usa exigirSesion");
    expect(violacionesDePagina('export const dynamic = "force-dynamic"; async function P() { await exigirDueno(); await datosDividendos(); }')).toEqual([]);
  });

  it.each(['"use client";', "<button>x</button>", "<script src=x />", "dangerouslySetInnerHTML={{}}", "fetch(url)", "useState(0)", '"use server";'])("«%s» se detecta como cliente o HTML crudo", (fuente) => {
    expect(PROHIBIDO_EN_PANTALLA.test(fuente)).toBe(true);
  });

  it("escribir en la base se detecta; leer, no", () => {
    expect(ESCRIBE.test("db.dividendoYahoo.create({})")).toBe(true);
    expect(ESCRIBE.test("tx.$executeRaw`DELETE`")).toBe(true);
    expect(ESCRIBE.test("db.dividendoYahoo.findMany({})")).toBe(false);
  });
});

describe("la pantalla real", () => {
  const todos = archivos(DIR);

  it("existe y trae sus piezas (no un directorio vacío)", () => {
    expect(todos.map(rel).sort()).toEqual(expect.arrayContaining(["Dial.tsx", "Dividendos.tsx", "ProyeccionBarras.tsx", "datos.ts", "page.tsx", "parametros.ts", "serializar.ts", "textos-dividendos.ts"]));
  });

  it("la página exige al dueño antes de leer", () => {
    expect(violacionesDePagina(leer(join(DIR, "page.tsx")))).toEqual([]);
  });

  it("ningún archivo es de cliente ni usa HTML crudo, script, botón, formulario o fetch", () => {
    expect(todos.filter((f) => PROHIBIDO_EN_PANTALLA.test(leer(f))).map(rel)).toEqual([]);
  });

  it("solo datos.ts y la página tocan la base; datos.ts es de servidor y solo lee", () => {
    expect(todos.filter((f) => TOCA_LA_BASE.test(leer(f))).map(rel).sort()).toEqual(["datos.ts", "page.tsx"]);
    const datos = leer(join(DIR, "datos.ts"));
    expect(datos).toMatch(/^import "server-only";/m);
    expect(todos.filter((f) => ESCRIBE.test(leer(f))).map(rel)).toEqual([]);
  });

  it("los componentes no importan la base ni el lector", () => {
    const componentes = todos.filter((f) => f.endsWith(".tsx") && !f.endsWith("page.tsx"));
    expect(componentes.length).toBeGreaterThan(3);
    expect(componentes.filter((f) => /from\s+["'](\.\/datos|@\/lib\/db|@prisma\/client)["']/.test(leer(f))).map(rel)).toEqual([]);
  });
});

describe("el menú", () => {
  it("«Dividendos» está en la lista, es solo del dueño y la familia no lo ve", () => {
    const s = (SECCIONES as readonly { readonly clave: string; readonly texto: string; readonly href: string; readonly soloDueno?: true }[]).find((x) => x.clave === "dividendos");
    expect(s).toMatchObject({ clave: "dividendos", texto: "Dividendos", href: "/dividendos", soloDueno: true });
    expect(seccionesVisibles(true).map((x) => x.clave)).not.toContain("dividendos");
    expect(seccionesVisibles(false).map((x) => x.clave)).toContain("dividendos");
  });

  it("las demás secciones de la familia siguen igual (nada se movió)", () => {
    expect(seccionesVisibles(true).map((x) => x.clave)).toEqual(["portafolio", "plan", "operar", "decisiones", "proyecciones", "datos-oficiales", "alertas"]);
  });
});
