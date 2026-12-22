// Apoyo de los candados de src/esperados (sin-yahoo y no-es-caja): el cierre transitivo de imports, calculado como el candado `leer-dueno`
// (tests/unit/operar/hoja/leer-dueno.candado.test.ts): el alias `@/` y las rutas relativas, `from`, `import "x"`, `import(` y `require(`, con comillas simples,
// dobles o de plantilla, sin comentarios, y un paquete o `node:` no es una ruta. Cuenta también los `import type` (el cierre es conservador). Con un
// lector inyectable para los controles positivos (fuentes inventadas en memoria). No es una prueba (no termina en .test.ts).
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

export const RAIZ = new URL("../../../", import.meta.url).pathname;
export const SRC = join(RAIZ, "src");

/** Lee un archivo por su ruta absoluta (con extensión); null si no existe. */
export type Lector = (rutaAbsoluta: string) => string | null;
export const lectorDeDisco: Lector = (ruta) => (existsSync(ruta) && statSync(ruta).isFile() ? readFileSync(ruta, "utf8") : null);
export const lectorEnMemoria = (archivos: ReadonlyMap<string, string>): Lector => (ruta) => archivos.get(ruta) ?? null;

export function archivosDe(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((n) => {
    const ruta = join(dir, n);
    return statSync(ruta).isDirectory() ? archivosDe(ruta) : /\.(ts|tsx)$/.test(n) ? [ruta] : [];
  });
}

/** Sin comentarios de bloque ni de línea (una mención en un comentario no es un uso). */
export const sinComentarios = (t: string): string => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

/** Los especificadores que un archivo importa. */
export const especificadores = (fuente: string): string[] =>
  [...sinComentarios(fuente).matchAll(/(?:\bfrom\s+|^\s*import\s+|\bimport\s*\(\s*|\brequire\s*\(\s*)["'`]([^"'`]+)["'`]/gm)].map((m) => m[1]!);

/** A dónde apunta un especificador desde `archivo`, sin extensión ni /index; null si no es una ruta de src. */
export function resolverEspecificador(especificador: string, archivo: string): string | null {
  const ruta = especificador.startsWith("@/") ? resolve(SRC, especificador.slice(2)) : /^\.\.?\//.test(especificador) ? resolve(dirname(archivo), especificador) : null;
  return ruta === null ? null : ruta.replace(/\.(?:tsx?|mjs|cjs|js)$/, "").replace(/\/index$/, "");
}

const archivoDe = (base: string, leer: Lector): string | null =>
  [`${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")].find((c) => leer(c) !== null) ?? null;

/** El cierre transitivo de imports desde `iniciales` (rutas absolutas con extensión): ruta absoluta → texto. */
export function cierreDe(iniciales: readonly string[], leer: Lector): Map<string, string> {
  const visto = new Map<string, string>();
  const pendientes = [...iniciales];
  for (let ruta = pendientes.pop(); ruta !== undefined; ruta = pendientes.pop()) {
    if (visto.has(ruta)) continue;
    const texto = leer(ruta);
    if (texto === null) continue;
    visto.set(ruta, texto);
    for (const e of especificadores(texto)) {
      const base = resolverEspecificador(e, ruta);
      const destino = base === null ? null : archivoDe(base, leer);
      if (destino !== null && !visto.has(destino)) pendientes.push(destino);
    }
  }
  return visto;
}

/** La ruta de `archivo` relativa a src, sin extensión: «dividendos/leer». */
export const deSrc = (archivo: string): string => relative(SRC, archivo).replace(/\.(?:tsx?)$/, "").replace(/\/index$/, "");
