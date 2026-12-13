/**
 * Estilos del panel de la conciliación en /datos-oficiales (BORRADO de /conciliacion): la hoja se carga con otras rutas, así
 * que cada regla va dentro de `.do-conc` y no toca clases de otras pantallas; ningún color fijo (claro y oscuro salen de los
 * tokens de tablero.css) y el estado no se dice solo con color (el texto lo acompaña, ver panel-dom.test.ts).
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const css = readFileSync(fileURLToPath(new URL("../../../../src/app/datos-oficiales/conciliacion/panel.css", import.meta.url)), "utf8");
const sinComentarios = css.replace(/\/\*[\s\S]*?\*\//g, "");
const selectores = sinComentarios.replace(/@media[^{]*\{/g, "").split("}").map((b) => b.split("{")[0]!.trim()).filter(Boolean);

describe("panel.css", () => {
  it("lee las reglas (si no, no probaría nada)", () => {
    expect(selectores.length).toBeGreaterThan(8);
  });

  it("toda regla va dentro de .do-conc", () => {
    for (const sel of selectores) for (const parte of sel.split(/,(?![^(]*\))/)) expect(parte.trim(), parte).toMatch(/^\.do-conc\b/);
  });

  it("sin colores fijos: todo por los tokens", () => {
    expect(sinComentarios.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/g) ?? []).toEqual([]);
    expect(sinComentarios).toMatch(/var\(--gain\)/);
    expect(sinComentarios).toMatch(/var\(--loss\)/);
  });

  it("el resumen del plegable mide al menos 44 px para el dedo y las tablas no desbordan la página", () => {
    expect(sinComentarios).toMatch(/\.do-conc > summary\s*\{[^}]*min-height:\s*44px/);
    expect(sinComentarios).toMatch(/\.do-conc table\.angosta\s*\{[^}]*min-width:\s*\d+px/);
  });
});
