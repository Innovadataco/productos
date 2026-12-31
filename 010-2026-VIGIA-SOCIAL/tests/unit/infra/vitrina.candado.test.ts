/**
 * Candado de la vitrina de componentes (E1-PR0): solo existe con VIGIA_VITRINA=1 exacto, y el comprobador del build
 * reconoce sus rutas web y sus archivos compilados. Que el build normal de verdad no la contiene lo prueba
 * `npm run build` (scripts/comprobar-vitrina.mjs), que falla si la señal queda siempre encendida.
 */
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { EXTENSION_VITRINA, SALIDA_NORMAL, SALIDA_VITRINA, carpetaDeSalida, extensionesDePagina } from "../../../next.config";
import { PREFIJO_VITRINA, rutasDeVitrina } from "../../../scripts/comprobar-vitrina.mjs";

describe("extensiones de página", () => {
  test("sin la señal, solo tsx y ts: las páginas .vitrina.tsx no son rutas", () => {
    expect(extensionesDePagina({})).toEqual(["tsx", "ts"]);
  });

  test.each(["0", "true", "si", " 1", "1 ", "01", ""])("con VIGIA_VITRINA=%j la vitrina sigue apagada", (valor) => {
    expect(extensionesDePagina({ VIGIA_VITRINA: valor })).not.toContain(EXTENSION_VITRINA);
  });

  test("con VIGIA_VITRINA=1 exacto se agrega vitrina.tsx", () => {
    expect(extensionesDePagina({ VIGIA_VITRINA: "1" })).toEqual(["tsx", "ts", "vitrina.tsx"]);
  });

  test("cada llamada devuelve una lista nueva: no se puede encender la vitrina mutando la base", () => {
    const primera = extensionesDePagina({});
    primera.push(EXTENSION_VITRINA);
    expect(extensionesDePagina({})).toEqual(["tsx", "ts"]);
  });
});

describe("carpeta de salida", () => {
  test("sin la señal, el build va a .next, la que sirve `next start`", () => {
    expect(carpetaDeSalida({})).toBe(SALIDA_NORMAL);
    expect(SALIDA_NORMAL).toBe(".next");
  });

  test("con la vitrina encendida, el build va a otra carpeta que `next start` no sirve", () => {
    expect(carpetaDeSalida({ VIGIA_VITRINA: "1" })).toBe(SALIDA_VITRINA);
    expect(SALIDA_VITRINA).not.toBe(SALIDA_NORMAL);
  });
});

describe("scripts del build", () => {
  const scripts = (JSON.parse(readFileSync(new URL("../../../package.json", import.meta.url), "utf8")) as {
    scripts: Record<string, string>;
  }).scripts;

  test("`npm run build` borra .next, fuerza la señal apagada y comprueba al final", () => {
    expect(scripts.build).toBe("node scripts/comprobar-vitrina.mjs --limpiar && VIGIA_VITRINA=0 next build && node scripts/comprobar-vitrina.mjs");
  });

  test("la vitrina tiene su propio build", () => {
    expect(scripts["build:vitrina"]).toBe("VIGIA_VITRINA=1 next build");
  });
});

describe("comprobador del build", () => {
  test("encuentra las rutas web de la vitrina y de su centinela", () => {
    expect(rutasDeVitrina(["/", "/api/salud", "/vitrina", "/vitrina/esfera", "/vitrina-candado"])).toEqual([
      "/vitrina",
      "/vitrina/esfera",
      "/vitrina-candado",
    ]);
  });

  test("encuentra los archivos compilados de la vitrina, relativos a .next/server/app", () => {
    expect(rutasDeVitrina(["page.js", "vitrina-candado/page.js", "vitrina/page_client-reference-manifest.js"])).toEqual([
      "/vitrina-candado/page.js",
      "/vitrina/page_client-reference-manifest.js",
    ]);
  });

  test("no confunde rutas que solo contienen la palabra más adentro", () => {
    expect(rutasDeVitrina(["/api/vitrina", "/otra/vitrina-candado", "api/vitrina/route.js"])).toEqual([]);
  });

  test("el prefijo es /vitrina", () => {
    expect(PREFIJO_VITRINA).toBe("/vitrina");
  });

  test("la página centinela existe y lleva la extensión de la vitrina", () => {
    expect(existsSync(new URL("../../../src/app/vitrina-candado/page.vitrina.tsx", import.meta.url))).toBe(true);
  });
});
