// Apoyo de la prueba de «a lo sumo 5 cifras a la vista» de la hoja de vida. No es una prueba.
//
// UNA CIFRA es un DATO DESTACADO: un texto con al menos un dígito, visible sin abrir ningún plegable y en una letra GRANDE (de UMBRAL_CIFRA_PX o más):
// lo que el ojo lee primero. Aquí se mide sobre el CSS REAL de la hoja (qué clases son de letra grande) y el DOM pintado (cuántos textos con dígitos las llevan),
// no contando el atributo `data-cifra` que la pantalla se pone sola (sería circular: un número grande sin ese atributo no se contaría).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { reglasDe } from "./apoyo-css";

export const UMBRAL_CIFRA_PX = 18;

/** El tamaño de letra (px) que declara una regla: `24px`, o el mínimo de un `clamp(22px, 7vw, 32px)`; NaN si no es de píxeles. */
export function tamanoEnPx(valor: string | undefined): number {
  const v = valor?.trim() ?? "";
  const clamp = /^clamp\(\s*(\d+(?:\.\d+)?)px\s*,/.exec(v);
  if (clamp) return Number(clamp[1]);
  const px = /^(\d+(?:\.\d+)?)px$/.exec(v);
  return px ? Number(px[1]) : Number.NaN;
}

/** Las clases (`hoja-…`) cuyo tamaño de letra es de cifra, según los CSS dados. */
export function clasesDeCifra(css: readonly string[]): string[] {
  const clases = new Set<string>();
  for (const fuente of css) {
    for (const r of reglasDe(fuente)) {
      if (!(tamanoEnPx(r.declaraciones["font-size"]) >= UMBRAL_CIFRA_PX)) continue;
      for (const s of r.selectores) {
        const m = /^(?:\.operar\s+)?\.(hoja-[\w-]+)$/.exec(s);
        if (m) clases.add(m[1]!);
      }
    }
  }
  return [...clases].sort();
}

/** Los textos con dígitos que llevan una de esas clases y no están dentro de un plegable. */
export function cifrasDestacadas(raiz: Element, clases: readonly string[]): string[] {
  const selector = clases.map((c) => `.${c}`).join(",");
  if (selector === "") return [];
  return [...raiz.querySelectorAll(selector)]
    .filter((e) => e.closest("details") === null && /\d/.test(e.textContent ?? ""))
    .map((e) => (e.textContent ?? "").replace(/\s+/g, " ").trim());
}

// Con process.cwd() y no con `new URL(…, import.meta.url)`: en el entorno jsdom ese URL no es el de Node y readFileSync no lo lee bien.
const leer = (n: string): string => readFileSync(join(process.cwd(), "src", "app", "operar", "hoja", n), "utf8");
/** Las clases de cifra de los CSS reales de la hoja. */
export const CLASES_DE_CIFRA = clasesDeCifra([leer("hoja.css"), leer("plegables-hoja.css")]);
