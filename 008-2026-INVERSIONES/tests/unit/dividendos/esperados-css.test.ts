// INV-SPEC-18 · F4 (ROJO) · arreglos de PANTALLA de la sección de esperados: lo que dice `dividendos.css`, leído como texto (sin navegador; el e2e zz-esperados-desborde.spec.ts mide lo mismo en pantalla).
//  1) react-review ALTO: el <span class="sr"> «en USD, no se convierte» es position:absolute y, sin ancestro posicionado, su posición estática queda fuera de la ventana y la PÁGINA gana scroll
//     horizontal entre 481 y ~649 px. Arreglo: `.dividendos details > .tabla { position: relative; }` (la caja de la tabla fuera del @media; así el span se recorta con su scroll).
//  2) react-review MEDIO-5: `td.texto{min-width:250px}` no se anula a ≤480 px (el reset estaba en `.t-esperado td`, de menor especificidad). Arreglo: `min-width:0` en la regla de `td.texto`
//     DENTRO del `@media (max-width: 480px)`.
//  3) react-review INFO-15: sobre 480 px la columna «Cómo se calculó» hereda `text-align:right`. Arreglo: `td.texto { text-align:left }` fuera del @media.
// CONTRATO DEL VERDE: las tres reglas viven en src/app/dividendos/dividendos.css con esos selectores; las lee un mini-analizador de CSS de este archivo (sin comentarios, con un nivel de @media).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SRC } from "./apoyo/esperados.ficticio";

interface Regla {
  /** El `@media` que la envuelve (texto normalizado) o null si va suelta. */
  readonly media: string | null;
  readonly selector: string;
  readonly cuerpo: string;
}

const normal = (t: string): string => t.replace(/\s+/g, " ").trim();

/** Un analizador mínimo: sin comentarios, reglas sueltas y reglas dentro de UN nivel de @media (no hay @supports ni anidados en este archivo). */
function reglasDe(css: string): readonly Regla[] {
  const limpio = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const reglas: Regla[] = [];
  const recorrer = (texto: string, media: string | null): void => {
    let i = 0;
    while (i < texto.length) {
      const abre = texto.indexOf("{", i);
      if (abre < 0) break;
      const cabecera = normal(texto.slice(i, abre));
      let nivel = 1;
      let j = abre + 1;
      while (j < texto.length && nivel > 0) {
        if (texto[j] === "{") nivel += 1;
        else if (texto[j] === "}") nivel -= 1;
        j += 1;
      }
      const cuerpo = texto.slice(abre + 1, j - 1);
      if (cabecera.startsWith("@media")) recorrer(cuerpo, normal(cabecera.slice("@media".length)));
      else if (!cabecera.startsWith("@")) reglas.push({ media, selector: cabecera, cuerpo: normal(cuerpo) });
      i = j;
    }
  };
  recorrer(limpio, null);
  return reglas;
}

const CSS = readFileSync(join(SRC, "app/dividendos/dividendos.css"), "utf8");
const REGLAS = reglasDe(CSS);
const MEDIA_TARJETA = "(max-width: 480px)";
/** Los selectores de una regla (separados por coma), normalizados. */
const selectores = (r: Regla): string[] => r.selector.split(",").map(normal);
const declara = (r: Regla, propiedad: string, valor: RegExp): boolean =>
  r.cuerpo.split(";").some((d) => { const [p, ...v] = d.split(":"); return normal(p ?? "") === propiedad && valor.test(normal(v.join(":"))); });

describe("controles positivos (el CSS de hoy y el analizador)", () => {
  it("el analizador separa reglas sueltas y las del @media: sin comentarios y con su selector y su cuerpo", () => {
    const r = reglasDe("/* x { a: b } */ .a, .b { color: red; }\n@media (max-width: 10px) {\n .c { top: 0; }\n}");
    expect(r).toEqual([
      { media: null, selector: ".a, .b", cuerpo: "color: red;" },
      { media: "(max-width: 10px)", selector: ".c", cuerpo: "top: 0;" },
    ]);
  });

  it("dividendos.css trae el @media (max-width: 480px) de la tarjeta, con varias reglas dentro", () => {
    expect(REGLAS.filter((r) => r.media === MEDIA_TARJETA).length).toBeGreaterThanOrEqual(8);
  });

  it("hoy: la tabla de esperados mide 720 px como mínimo y `td.texto` pide 250 px, ambos fuera del @media", () => {
    const tabla = REGLAS.find((r) => r.media === null && selectores(r).includes(".dividendos table.t-esperado"));
    expect(tabla, "falta .dividendos table.t-esperado").toBeDefined();
    expect(declara(tabla!, "min-width", /^720px$/)).toBe(true);
    const texto = REGLAS.find((r) => r.media === null && selectores(r).some((s) => /td\.texto$/.test(s)) && declara(r, "min-width", /^250px$/));
    expect(texto, "falta td.texto{min-width:250px}").toBeDefined();
  });

  it("hoy: `.sr` (tablero.css) es position:absolute y no hay ancestro posicionado sin el arreglo: por eso hace falta `position: relative` en la caja de la tabla", () => {
    const tablero = reglasDe(readFileSync(join(SRC, "app/tablero/tablero.css"), "utf8"));
    const sr = tablero.find((r) => r.media === null && selectores(r).includes(".sr"));
    expect(sr, "falta la regla .sr de tablero.css").toBeDefined();
    expect(declara(sr!, "position", /^absolute$/)).toBe(true);
    const caja = tablero.find((r) => r.media === null && selectores(r).includes(".tabla"));
    expect(caja, "falta la regla .tabla de tablero.css").toBeDefined();
    expect(declara(caja!, "overflow-x", /^auto$/)).toBe(true);
  });
});

describe("ALTO · la caja de la tabla es el ancestro posicionado del span .sr", () => {
  it("`.dividendos details > .tabla` lleva `position: relative` en una regla SUELTA (no solo dentro del @media de tarjetas)", () => {
    const suelta = REGLAS.filter((r) => r.media === null && selectores(r).includes(".dividendos details > .tabla"));
    expect(suelta.length, "falta una regla suelta para `.dividendos details > .tabla`").toBeGreaterThan(0);
    expect(suelta.some((r) => declara(r, "position", /^relative$/)), `las reglas sueltas de la caja de la tabla no dicen position: relative: ${suelta.map((r) => r.cuerpo).join(" | ")}`).toBe(true);
  });

  it("el @media de tarjetas no le quita el `position: relative` a la caja de la tabla", () => {
    for (const r of REGLAS.filter((x) => x.media === MEDIA_TARJETA && selectores(x).includes(".dividendos details > .tabla"))) {
      expect(declara(r, "position", /^(static|absolute|fixed|sticky)$/), r.cuerpo).toBe(false);
    }
  });
});

describe("MEDIO-5 · `td.texto` no impone 250 px de ancho mínimo a ≤480 px", () => {
  it("dentro del @media (max-width: 480px), la regla de `td.texto` dice `min-width: 0`", () => {
    const dentro = REGLAS.filter((r) => r.media === MEDIA_TARJETA && selectores(r).some((s) => /td\.texto$/.test(s)));
    expect(dentro.length, "falta una regla de `td.texto` dentro del @media (max-width: 480px)").toBeGreaterThan(0);
    expect(dentro.some((r) => declara(r, "min-width", /^0(px)?$/)), `ninguna regla de td.texto a ≤480 px anula el min-width: ${dentro.map((r) => r.cuerpo).join(" | ")}`).toBe(true);
  });

  it("la anulación es tan específica como la regla de 250 px (mismo selector o uno más específico: `.dividendos .t-esperado td.texto`)", () => {
    const anula = REGLAS.filter((r) => r.media === MEDIA_TARJETA && declara(r, "min-width", /^0(px)?$/) && selectores(r).some((s) => /td\.texto$/.test(s)));
    expect(anula.length).toBeGreaterThan(0);
    for (const r of anula) expect(selectores(r).filter((s) => /td\.texto$/.test(s)).every((s) => /\.dividendos\b/.test(s) && /\.t-esperado\b/.test(s)), r.selector).toBe(true);
  });
});

describe("INFO-15 · sobre 480 px la columna «Cómo se calculó» va alineada a la izquierda", () => {
  it("una regla SUELTA de `td.texto` dice `text-align: left`", () => {
    const sueltas = REGLAS.filter((r) => r.media === null && selectores(r).some((s) => /td\.texto$/.test(s)));
    expect(sueltas.length).toBeGreaterThan(0);
    expect(sueltas.some((r) => declara(r, "text-align", /^left$/)), `ninguna regla suelta de td.texto alinea a la izquierda: ${sueltas.map((r) => r.cuerpo).join(" | ")}`).toBe(true);
  });

  it("y el @media de tarjetas no la devuelve a la derecha", () => {
    for (const r of REGLAS.filter((x) => x.media === MEDIA_TARJETA && selectores(x).some((s) => /td\.texto$/.test(s)))) {
      expect(declara(r, "text-align", /^right$/), r.cuerpo).toBe(false);
    }
  });
});
