// CANDADO de las pantallas retiradas (orden de Jelk, BORRADO de /conciliacion y /analisis): esas dos rutas ya no son páginas. Su
// información vive en otro sitio (el detalle de la conciliación, en /datos-oficiales; el riesgo y los puntos para revisar, en el
// tablero; la tabla por especie, en la hoja de vida de /operar) y las dos direcciones solo redirigen (308), para que los favoritos
// del dueño no den 404. Este candado impide volver a crearlas como páginas:
//   - ninguna carpeta de src/app resuelve a /analisis ni a /conciliacion con una `page` o una `route` (tampoco dentro de un grupo
//     `(grupo)` ni con rutas anidadas), y las carpetas src/app/analisis y src/app/conciliacion no existen;
//   - no hay `pages/` del enrutador viejo;
//   - el menú no las ofrece y ningún enlace de src/app apunta a ellas;
//   - next.config.ts las redirige de forma permanente (308).
// src/analisis/** y src/conciliacion/** (la lógica que usan el simulador, la IA, los dividendos y el CLI) NO se tocan: se vigilan
// aparte, y deben seguir existiendo. Con controles positivos sobre listas de archivos inventadas.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, posix, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";
import nextConfig from "../../../next.config";
import { SECCIONES } from "@/app/tablero/secciones";

const RAIZ = process.cwd();
const APP = join(RAIZ, "src", "app");
const RETIRADAS = ["analisis", "conciliacion"] as const;
const ARCHIVO_DE_RUTA = /^(page|route)\.(?:[cm]?[jt]sx?)$/;

/** Todos los archivos de un árbol, con ruta relativa al árbol y barras `/`. */
function archivos(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((n) => {
    const ruta = join(dir, n);
    return statSync(ruta).isDirectory() ? archivos(ruta).map((a) => posix.join(n, a)) : [n];
  });
}

/** La ruta pública que resuelve una página o ruta de `src/app` (sin grupos `(g)`, sin carpetas privadas `_x` ni «slots» `@x`), o null. */
export function rutaDe(archivo: string): string | null {
  const partes = archivo.split("/");
  const nombre = partes.pop()!;
  if (!ARCHIVO_DE_RUTA.test(nombre)) return null;
  if (partes.some((p) => p.startsWith("_") || p.startsWith("@"))) return null;
  return `/${partes.filter((p) => !/^\(.+\)$/.test(p)).join("/")}`;
}

/** Las rutas que caen en una pantalla retirada (la misma o anidada). */
export function violaciones(lista: readonly string[]): string[] {
  return lista.flatMap((a) => {
    const ruta = rutaDe(a);
    return ruta !== null && RETIRADAS.some((r) => ruta === `/${r}` || ruta.startsWith(`/${r}/`)) ? [`${a} → ${ruta}`] : [];
  });
}

describe("el detector muerde (controles positivos)", () => {
  it("una página en la carpeta vieja, dentro de un grupo, anidada o como route.ts se detecta", () => {
    expect(violaciones(["analisis/page.tsx"])).toEqual(["analisis/page.tsx → /analisis"]);
    expect(violaciones(["conciliacion/page.tsx"])).toEqual(["conciliacion/page.tsx → /conciliacion"]);
    expect(violaciones(["(panel)/analisis/page.jsx"])).toEqual(["(panel)/analisis/page.jsx → /analisis"]);
    expect(violaciones(["conciliacion/[corte]/page.ts"])).toEqual(["conciliacion/[corte]/page.ts → /conciliacion/[corte]"]);
    expect(violaciones(["analisis/route.ts"])).toEqual(["analisis/route.ts → /analisis"]);
  });

  it("lo que no es una página de esas rutas no se confunde: otras pantallas, componentes, carpetas privadas y rutas parecidas", () => {
    expect(violaciones([
      "page.tsx", "datos-oficiales/page.tsx", "operar/page.tsx", "analisis/Analisis.tsx", "analisis-IA/page.tsx", "api/analisis/route.ts",
      "_comun/analisis/page.tsx", "datos-oficiales/conciliacion/PanelConciliacion.tsx", "tablero/riesgo/Riesgo.tsx", "x/conciliacion/page.tsx",
    ])).toEqual([]);
  });

  it("rutaDe resuelve grupos, privadas y slots", () => {
    expect(rutaDe("(a)/b/page.tsx")).toBe("/b");
    expect(rutaDe("_x/page.tsx")).toBeNull();
    expect(rutaDe("@s/page.tsx")).toBeNull();
    expect(rutaDe("page.tsx")).toBe("/");
    expect(rutaDe("a/layout.tsx")).toBeNull();
  });
});

describe("las pantallas retiradas no existen como páginas", () => {
  const delArbol = archivos(APP);

  it("recorre src/app entero (no un árbol vacío)", () => {
    expect(delArbol.length).toBeGreaterThan(50);
    expect(delArbol).toEqual(expect.arrayContaining(["page.tsx", "datos-oficiales/page.tsx", "tablero/Tablero.tsx"]));
  });

  it.each(RETIRADAS)("src/app/%s no existe (ni vacía)", (nombre) => {
    expect(existsSync(join(APP, nombre))).toBe(false);
  });

  it("ninguna página ni route de src/app resuelve a /analisis ni a /conciliacion", () => {
    expect(violaciones(delArbol)).toEqual([]);
  });

  it("no hay el enrutador viejo (pages/) en ningún lugar de la app", () => {
    expect(existsSync(join(RAIZ, "pages"))).toBe(false);
    expect(existsSync(join(RAIZ, "src", "pages"))).toBe(false);
  });

  it("la lógica de src/analisis y src/conciliacion se conserva (la usan el simulador, la IA, los dividendos y el CLI)", () => {
    for (const f of ["src/analisis/analizar.ts", "src/analisis/observaciones.ts", "src/conciliacion/leer.ts", "src/conciliacion/conciliar.ts"]) expect(existsSync(join(RAIZ, f)), f).toBe(true);
  });
});

describe("nadie las ofrece ni las enlaza", () => {
  it("el menú no trae «Conciliación» ni «Análisis»", () => {
    const claves = SECCIONES.map((s) => s.clave as string);
    const rutas = SECCIONES.map((s) => s.href as string);
    for (const r of RETIRADAS) {
      expect(claves).not.toContain(r);
      expect(rutas).not.toContain(`/${r}`);
    }
  });

  it("ningún texto de src nombra la ruta /analisis ni /conciliacion (ni como enlace ni en una nota; los comentarios que explican el cambio no cuentan)", () => {
    const sinComentarios = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
    const enlaces = archivos(join(RAIZ, "src")).filter((a) => /\.(ts|tsx)$/.test(a)).flatMap((a) => {
      const t = sinComentarios(readFileSync(join(RAIZ, "src", ...a.split("/")), "utf8"));
      return [...t.matchAll(/(?<![\w@./-])(\/(?:analisis|conciliacion))(?![\w-])/g)].map((m) => `${relative(RAIZ, join(RAIZ, "src", a)).split(sep).join("/")}: ${m[1]}`);
    });
    expect(enlaces).toEqual([]);
  });
});

describe("next.config.ts las redirige (308) para que los favoritos no den 404", () => {
  it("/analisis va al tablero y /conciliacion al detalle en /datos-oficiales, las dos permanentes", async () => {
    const redirecciones = await nextConfig.redirects!();
    const de = (origen: string) => redirecciones.find((r) => r.source === origen);
    expect(de("/analisis")).toEqual({ source: "/analisis", destination: "/", permanent: true });
    expect(de("/conciliacion")).toEqual({ source: "/conciliacion", destination: "/datos-oficiales#conciliacion", permanent: true });
  });

  it("las cabeceras de seguridad siguen en todas las rutas (el cambio no las toca)", async () => {
    const cabeceras = await nextConfig.headers!();
    expect(cabeceras).toHaveLength(1);
    expect(cabeceras[0]!.source).toBe("/:path*");
    expect(cabeceras[0]!.headers.map((h) => h.key)).toEqual(expect.arrayContaining(["X-Frame-Options", "Strict-Transport-Security", "X-Robots-Tag"]));
  });
});
