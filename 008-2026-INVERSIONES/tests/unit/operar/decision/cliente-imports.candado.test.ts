// E2' · MEDIO 2 de la revisión delta de React, ronda 6 (regla invertida) · «el cliente no importa el dominio en ejecución».
// QUÉ CUBRE: los archivos del cliente son TODOS los que alcanza, por imports de ejecución relativos o de `@/app/**`, un archivo con la directiva "use client" dentro de src/app/operar (más
// `decision/vista.ts`, que arma la zona del dueño). De cada uno, TODO import de ejecución que no sea relativo, de `@/app/**` o de `react`/`react-dom` tiene que estar en HOJAS (sin imports en ejecución, se
// comprueba) o en PREVIOS (ya estaban antes de E2'; deuda, no hojas). No hay lista blanca de prefijos: un módulo nuevo de cualquier origen (`@/lib`, `@/auth`, `next/server`, `node:fs`, un paquete) falla.
// Formas que ve: `import … from`, `export … from`, `export * from`, `import "x"` sin enlaces, `import("x")` dinámico, con comillas dobles o simples. No ve `import type` ni `export type`.
// QUÉ NO CUBRE: lo que importan los PREVIOS (@/operar/pantalla/*, @/operar/hoja/serie, @prisma/client) no se sigue: es deuda de E3'. Tampoco `require()`. Candado de lectura del código fuente.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { describe, expect, it } from "vitest";

/** HOJAS: módulo → ruta en disco. Una hoja no tiene imports en ejecución, y eso se comprueba abajo, sea de E2' o de antes. */
const HOJAS: Readonly<Record<string, string>> = {
  "@/operar/guardadas/comisionista-dueno": "src/operar/guardadas/comisionista-dueno.ts",
  "@/operar/guardadas/formas-valor": "src/operar/guardadas/formas-valor.ts",
  "@/operar/senales/minimo-cierres": "src/operar/senales/minimo-cierres.ts",
  "@/operar/senales/orden-senales": "src/operar/senales/orden-senales.ts",
  // E3' · T6 (decisión (a) de Fábrica): tipos.ts no importa nada en ejecución (solo `export type … from "./umbrales"`, que el candado no cuenta); lo usa vista-senales.ts para los predicados de estado y MOTIVOS_SIN_DATO.
  "@/operar/senales/tipos": "src/operar/senales/tipos.ts",
  "@/datos-oficiales/decretos/moneda": "src/datos-oficiales/decretos/moneda.ts",
  "@/proyecciones/tipos": "src/proyecciones/tipos.ts", // previo a E2' (166bdf678)
};
/** PREVIOS (deuda, no hojas), por archivo: ya estaban antes de E2' y no se tocan en esta entrega. La verificación del bundle va a E3'. */
const PREVIOS: Readonly<Record<string, readonly string[]>> = {
  "src/app/operar/Simulador.tsx": ["@/operar/pantalla/aviso-precio", "@/operar/pantalla/precio-sugerido", "@/operar/pantalla/precio-yahoo", "@/operar/pantalla/marca-del-cliente"],
  "src/app/operar/hoja/GraficaHoja.tsx": ["@/operar/hoja/serie"],
  "src/app/operar/decision/formato.ts": ["@prisma/client"],
  "src/app/operar/decision/vista-senales.ts": ["@prisma/client"],
  "src/app/operar/decision/vista.ts": ["@prisma/client"],
};
const LIBRES = new Set(["react", "react-dom"]);
// Cuatro formas: (1) import con enlaces, (2) export { … } / export * (… as x) from, (3) import "x" sin enlaces, (4) import("x") dinámico. Comillas dobles o simples. `[^;"']` evita saltar de una sentencia a otra.
const IMPORT_EJECUCION = /^[ \t]*import\s+(?!type\b)[^;"']*?\bfrom\s*(["'])([^"']+)\1|^[ \t]*export\s+(?!type\b)(?:\*|\{)[^;"']*?\bfrom\s*(["'])([^"']+)\3|^[ \t]*import\s*(["'])([^"']+)\5|\bimport\s*\(\s*(["'])([^"']+)\7\s*\)/gm;
/** Los módulos que un fuente trae en ejecución (no `import type` ni `export type`). */
const modulosDe = (fuente: string): string[] => [...fuente.matchAll(IMPORT_EJECUCION)].map((m) => (m[2] ?? m[4] ?? m[6] ?? m[8])!);
const enEjecucion = (ruta: string): string[] => modulosDe(readFileSync(ruta, "utf8"));

const todos = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? todos(join(dir, e.name)) : /\.(ts|tsx)$/.test(e.name) ? [join(dir, e.name)] : []));
const resolver = (desde: string, m: string): string | null => {
  const base = m.startsWith("@/app/") ? join("src/app", m.slice("@/app/".length)) : m.startsWith(".") ? normalize(join(dirname(desde), m)) : null;
  if (base === null) return null;
  return [".ts", ".tsx", "/index.ts", "/index.tsx"].map((x) => base + x).find((p) => existsSync(p)) ?? null;
};
const raices = todos("src/app/operar").filter((f) => /^\s*["']use client["']/.test(readFileSync(f, "utf8")));
const alcanzados = (inicio: readonly string[]): string[] => {
  const vistos = new Set<string>();
  const pila = [...inicio];
  while (pila.length > 0) {
    const f = pila.pop()!;
    if (vistos.has(f)) continue;
    vistos.add(f);
    for (const m of enEjecucion(f)) { const r = resolver(f, m); if (r !== null) pila.push(r); }
  }
  return [...vistos].sort();
};
const CLIENTE = alcanzados([...raices, "src/app/operar/decision/vista.ts"]);
/** La regla invertida: lo que no es relativo, de `@/app/**` ni libre, tiene que ser una hoja o un previo de ese archivo. */
const permitido = (ruta: string, m: string): boolean => m.startsWith(".") || m.startsWith("@/app/") || LIBRES.has(m) || m in HOJAS || (PREVIOS[ruta] ?? []).includes(m);
const fueraDeListaEn = (ruta: string, modulos: readonly string[]): string[] => modulos.filter((m) => !permitido(ruta, m));
const fueraDeLista = (ruta: string): string[] => fueraDeListaEn(ruta, enEjecucion(ruta));

describe("el cliente solo importa del dominio lo que está en la lista", () => {
  it("el alcance es el correcto: ve los archivos que corren en el navegador (Simulador, Decision, vista-senales, vista y sus textos)", () => {
    expect(raices.length).toBeGreaterThan(2);
    for (const f of ["src/app/operar/Simulador.tsx", "src/app/operar/decision/Decision.tsx", "src/app/operar/decision/vista-senales.ts", "src/app/operar/decision/vista.ts", "src/app/operar/decision/textos-senales.ts"]) expect(CLIENTE, f).toContain(f);
  });
  it.each(CLIENTE)("%s: todo import de ejecución externo es una hoja o un previo listado", (ruta) => {
    expect(fueraDeLista(ruta), `${ruta} importa fuera de la lista`).toEqual([]);
  });
  it("las hojas no tienen imports en ejecución", () => {
    for (const [m, ruta] of Object.entries(HOJAS)) expect(enEjecucion(ruta), m).toEqual([]);
  });
  it("cada previo listado existe de verdad en su archivo (la lista no acumula basura)", () => {
    for (const [ruta, mods] of Object.entries(PREVIOS)) for (const m of mods) expect(enEjecucion(ruta), `${ruta} ya no importa ${m}`).toContain(m);
  });
  // E3b (a) · A5 · `marca-del-cliente` (la marca «escrito por Jelk» que pone el formulario) no es un previo de E2' ni una hoja (importa una hoja), pero los PREVIOS no se siguen: se comprueba aquí que solo trae
  // la hoja de la clave y su valor, sin ningún módulo de servidor.
  it("marca-del-cliente solo importa una hoja de la marca (sin imports de ejecución), y esa hoja no importa nada", () => {
    const ruta = "src/operar/pantalla/marca-del-cliente.ts";
    expect(enEjecucion(ruta)).toEqual(["./marca-precio-escrito"]);
    expect(enEjecucion("src/operar/pantalla/marca-precio-escrito.ts")).toEqual([]);
  });
});

describe("la extracción de imports de ejecución (cada forma, con una cadena de ejemplo)", () => {
  it.each([
    ['import { a } from "@/x/a";', "@/x/a"],
    ["import { a } from '@/x/a';", "@/x/a"],
    ['import a, { b } from "@/x/a";', "@/x/a"],
    ['import * as a from "@/x/a";', "@/x/a"],
    ['import {\n  a,\n  b,\n} from "@/x/a";', "@/x/a"],
    ['export { a } from "@/x/a";', "@/x/a"],
    ["export { a as b } from '@/x/a';", "@/x/a"],
    ['export * from "@/x/a";', "@/x/a"],
    ['export * as a from "@/x/a";', "@/x/a"],
    ['export {\n  a,\n} from "@/x/a";', "@/x/a"],
    ['import "@/x/a";', "@/x/a"],
    ["import '@/x/a';", "@/x/a"],
    ['const m = await import("@/x/a");', "@/x/a"],
    ["const m = import('@/x/a');", "@/x/a"],
    ['const m = import( "@/x/a" )', "@/x/a"],
  ])("ve %j", (fuente, modulo) => {
    expect(modulosDe(fuente)).toEqual([modulo]);
  });
  it.each([
    'import type { A } from "@/x/a";',
    'import type A from "@/x/a";',
    'export type { A } from "@/x/a";',
    'export type * from "@/x/a";',
    'export const a = 1;',
    'const importante = "@/x/a";',
    '// import { a } from "@/x/a";',
  ])("no ve %j", (fuente) => {
    expect(modulosDe(fuente)).toEqual([]);
  });
  it("varias formas en un mismo fuente salen todas, en su orden", () => {
    const f = 'import "@/x/a";\nimport { b } from \'@/x/b\';\nexport * from "@/x/c";\nexport { d } from "@/x/d";\nconst e = import("@/x/e");\nimport type { F } from "@/x/f";\n';
    expect(modulosDe(f)).toEqual(["@/x/a", "@/x/b", "@/x/c", "@/x/d", "@/x/e"]);
  });
});

describe("la regla es invertida: todo lo que no es relativo, de `@/app/**` o libre tiene que estar en la lista", () => {
  const RUTA = "src/app/operar/decision/vista.ts";
  it.each(["@/lib/db", "@/auth/sesion", "@/plan/x", "@/precios/yahoo", "@/ia/hash", "@/operar/senales/construir", "@/datos-oficiales/x", "next/server", "node:fs", "pg", "@prisma/client/runtime/library"])("%s, fuera de la lista, se marca", (m) => {
    expect(fueraDeListaEn("src/app/operar/Decision.tsx", [m])).toEqual([m]);
  });
  it.each(["./vista-senales", "../tablero/formato", "@/app/tablero/formato", "react", "react-dom"])("%s no se marca (relativo, de `@/app/**` o libre)", (m) => {
    expect(fueraDeListaEn(RUTA, [m])).toEqual([]);
  });
  it("una hoja y un previo listado no se marcan; el mismo previo en otro archivo sí", () => {
    expect(fueraDeListaEn(RUTA, ["@/operar/senales/orden-senales", "@prisma/client"])).toEqual([]);
    expect(fueraDeListaEn("src/app/operar/decision/Decision.tsx", ["@prisma/client"])).toEqual(["@prisma/client"]);
  });
});
