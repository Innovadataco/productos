// H10-REV B5 · candado de duplicados y de limpieza de la hoja de vida (src/operar/hoja y src/app/operar/hoja): cada cosa se define UNA vez.
//  - el día AAAA-MM-DD de una fecha: una sola función (`diaIso`, src/operar/hoja/dia.ts), no `iso`, `diaDe` ni `aDia` copiados;
//  - la clase de color de un tono (gain, loss): un solo módulo (tono.ts);
//  - el texto «No se pudo calcular la proyección.» y los textos de motivo («Datos insuficientes: …»): una sola redacción por motivo, en textos.ts;
//  - ningún import sin usar y ningún `as MotivoInsuficiente` (el tipo ya lo trae la unión).
// Con control positivo y negativo sobre fuentes inventadas. Inventado.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = process.cwd();
const DIRS = [join(RAIZ, "src", "operar", "hoja"), join(RAIZ, "src", "app", "operar", "hoja")];

function archivos(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((n) => {
    const ruta = join(dir, n);
    return statSync(ruta).isDirectory() ? archivos(ruta) : /\.(ts|tsx)$/.test(n) ? [ruta] : [];
  });
}
const sinComentarios = (t: string): string => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const FUENTES = DIRS.flatMap(archivos).map((f) => ({ ruta: relative(RAIZ, f), texto: sinComentarios(readFileSync(f, "utf8")) }));
const dondeAparece = (patron: RegExp): string[] => FUENTES.filter((f) => patron.test(f.texto)).map((f) => f.ruta);

/** Los nombres que un archivo importa y no usa (ni como valor ni como tipo). Solo mira `import { a, type b as c } from` y `import a from`. */
export function importsSinUsar(fuente: string): string[] {
  const t = sinComentarios(fuente);
  const nombres: string[] = [];
  for (const m of t.matchAll(/import\s+(?:type\s+)?(?:(\w+)\s*,?\s*)?(?:\{([^}]*)\})?\s*from\s*["'][^"']+["']/g)) {
    if (m[1]) nombres.push(m[1]);
    for (const parte of (m[2] ?? "").split(",")) {
      const limpio = parte.replace(/^\s*type\s+/, "").trim();
      if (limpio !== "") nombres.push(limpio.includes(" as ") ? limpio.split(" as ")[1]!.trim() : limpio);
    }
  }
  const sinImports = t.replace(/import\s+[^;]*?from\s*["'][^"']+["'];?/g, "");
  return nombres.filter((n) => !new RegExp(`\\b${n}\\b`).test(sinImports));
}

describe("el detector de imports sin usar muerde", () => {
  it("encuentra el que sobra y deja pasar el usado (valor, tipo y alias)", () => {
    expect(importsSinUsar('import { a, b } from "x";\nconst y = a;')).toEqual(["b"]);
    expect(importsSinUsar('import { type T, v as w } from "x";\nconst y: T = w;')).toEqual([]);
    expect(importsSinUsar('import React from "react";\nexport const z = 1;')).toEqual(["React"]);
    expect(importsSinUsar('import "./estilos.css";\nexport const z = 1;')).toEqual([]);
  });
  it("un nombre que solo aparece en un comentario no cuenta como usado", () => {
    expect(importsSinUsar('import { a } from "x";\n// a se usa luego\nexport const z = 1;')).toEqual(["a"]);
  });
});

describe("la hoja de vida define cada cosa una vez", () => {
  it("el día AAAA-MM-DD de una Date se arma en un solo lugar (src/operar/hoja/dia.ts)", () => {
    expect(dondeAparece(/toISOString\(\)\.slice\(0,\s*10\)/)).toEqual([join("src", "operar", "hoja", "dia.ts")]);
    expect(dondeAparece(/\bexport const diaIso\b/)).toEqual([join("src", "operar", "hoja", "dia.ts")]);
  });

  it("la clase de color de un tono (`hoja-tono-gain`, `hoja-tono-loss`) sale de un solo módulo (tono.ts)", () => {
    expect(dondeAparece(/hoja-tono-gain/)).toEqual([join("src", "app", "operar", "hoja", "tono.ts")]);
    expect(dondeAparece(/hoja-tono-loss/)).toEqual([join("src", "app", "operar", "hoja", "tono.ts")]);
  });

  it("«No se pudo calcular la proyección.» está escrito una vez (ERROR_PROYECCION, en textos.ts)", () => {
    expect(dondeAparece(/No se pudo calcular la proyección/)).toEqual([join("src", "app", "operar", "hoja", "textos.ts")]);
  });

  it("los motivos de la proyección tienen una sola redacción: MOTIVO_PROYECCION se define una vez y no hay otra tabla (TEXTO_SIN_CIFRAS)", () => {
    expect(dondeAparece(/\bTEXTO_SIN_CIFRAS\b/)).toEqual([]);
    expect(FUENTES.filter((f) => /\bconst MOTIVO_PROYECCION\b/.test(f.texto)).map((f) => f.ruta)).toEqual([join("src", "app", "operar", "hoja", "textos.ts")]);
    expect(dondeAparece(/Historia corta: todavía no alcanza|no hay con qué proyectar/)).toEqual([]);
  });

  it("ningún `as MotivoInsuficiente`: el tipo ya viene en la unión", () => {
    expect(dondeAparece(/\bas\s+MotivoInsuficiente\b/)).toEqual([]);
  });
});

describe("la hoja de vida no deja imports sin usar", () => {
  it.each(FUENTES.map((f) => [f.ruta] as const))("%s", (ruta) => {
    const f = FUENTES.find((x) => x.ruta === ruta)!;
    expect(importsSinUsar(readFileSync(join(RAIZ, f.ruta), "utf8"))).toEqual([]);
  });
});
