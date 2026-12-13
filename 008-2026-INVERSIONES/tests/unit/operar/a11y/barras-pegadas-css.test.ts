// Barras pegadas (K, C) · lo que dice el CSS, centralizado en tablero.css (otras ramas tocan datos-oficiales.css y analisis.css: aquí no se cambian).
//  K  con ancho < 768 px el encabezado (header.top) NO queda pegado: solo el reloj; y el scroll-padding de TODAS las pantallas pasa a ser el alto del reloj (--alto-reloj).
//  C  con alto <= 480 px nada queda pegado y los márgenes/rellenos de desplazamiento de TODAS las pantallas son 0.
// La medición real (en el navegador) está en tests/e2e/zz-barras-pegadas.spec.ts.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync("src/app/tablero/tablero.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
/** El cuerpo de la primera `@media <consulta> { ... }` (con llaves anidadas). */
function media(consulta: string): string {
  const i = css.indexOf(`@media ${consulta}`);
  if (i < 0) return "";
  const ini = css.indexOf("{", i);
  let n = 0;
  for (let j = ini; j < css.length; j += 1) {
    if (css[j] === "{") n += 1;
    if (css[j] === "}" && --n === 0) return css.slice(ini + 1, j);
  }
  return "";
}

describe("K · en el móvil solo el reloj queda pegado", () => {
  const angosto = media("(max-width: 767px)");
  const movil = media("(max-width: 767px) and (min-height: 481px)");
  it("con menos de 768 px el encabezado no es sticky", () => {
    expect(angosto).toMatch(/header\.top\s*\{[^}]*position:\s*static/);
  });
  it("con menos de 768 px el scroll-padding de toda pantalla con <main> es el alto del reloj (--alto-reloj), con más fuerza que el de cada pantalla", () => {
    expect(movil).toMatch(/html:root:root\s*\{[^}]*scroll-padding-top:\s*var\(--alto-reloj/);
  });
  it("con menos de 768 px los scroll-margin-top de todas las pantallas se anulan (solo cuenta el reloj)", () => {
    expect(movil).toMatch(/scroll-margin-top:\s*0\s*!important/);
  });
  it("el escritorio no cambia: el encabezado sigue sticky bajo el reloj", () => {
    expect(css).toMatch(/header\.top\s*\{[^}]*position:\s*sticky;[^}]*top:\s*var\(--alto-reloj/);
  });
});

describe("C · con alto <= 480 px, todas las pantallas sin márgenes de desplazamiento", () => {
  const bajo = media("(max-height: 480px)");
  it("el encabezado sigue estático y el relleno y el margen de desplazamiento son 0 en todas las pantallas", () => {
    expect(bajo).toMatch(/header\.top\s*\{[^}]*position:\s*static/);
    expect(bajo).toMatch(/html:root:root\s*\{[^}]*scroll-padding-top:\s*0/);
    expect(bajo).toMatch(/scroll-margin-top:\s*0\s*!important/);
  });
});
