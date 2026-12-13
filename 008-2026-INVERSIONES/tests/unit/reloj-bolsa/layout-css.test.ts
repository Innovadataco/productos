// El reloj está en el layout raíz, sobre el contenido, y el CSS reserva su altura para los encabezados fijos (rebanada 9).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SRC } from "../analisis/candados";

const leer = (r: string): string => readFileSync(join(SRC, r), "utf8");

describe("layout raíz", () => {
  const layout = leer("app/layout.tsx");

  it("pinta el reloj antes de los hijos, con los datos del servidor", () => {
    expect(layout).toContain("<RelojBolsa");
    expect(layout.indexOf("<RelojBolsa")).toBeLessThan(layout.indexOf("{children}"));
    expect(layout).toContain("datosReloj()");
  });
});

describe("CSS", () => {
  const reloj = (): string => leer("app/_comun/reloj-bolsa/reloj-bolsa.css");

  it("la barra es fija arriba, por encima del encabezado (z-index 6) y publica su altura", () => {
    const css = reloj();
    expect(css).toMatch(/\.reloj-bolsa\s*\{[^}]*position:\s*sticky;[^}]*top:\s*0;[^}]*z-index:\s*6/);
    expect(css).toMatch(/:root\s*\{[^}]*--alto-reloj:\s*\d+px/);
  });

  it("la altura es constante por media query y respeta reducir movimiento", () => {
    const css = reloj();
    expect(css).toMatch(/@media\s*\(max-width:\s*\d+px\)\s*\{[^}]*--alto-reloj:\s*\d+px/);
    expect(css).toContain("prefers-reduced-motion");
  });

  it("el encabezado de las páginas queda debajo de la barra", () => {
    expect(leer("app/tablero/tablero.css")).toMatch(/header\.top\s*\{[^}]*top:\s*var\(--alto-reloj/);
  });

  it("la pantalla de ingreso resta la barra de su altura mínima", () => {
    expect(leer("app/ingresar/acceso.css")).toMatch(/\.acceso\s*\{[^}]*min-height:\s*calc\(100dvh\s*-\s*var\(--alto-reloj/);
  });

  it("los desplazamientos que dependen del encabezado fijo suman la altura máxima de la barra (64 px)", () => {
    expect(leer("app/proyecciones/proyecciones.css")).toContain("calc(132px + var(--alto-reloj");
    expect(leer("app/_plan/plan.css")).toContain("scroll-margin-top: 224px");
    expect(leer("app/datos-oficiales/datos-oficiales.css")).toMatch(/scroll-margin-top: 192px[\s\S]*scroll-margin-top: 304px/);
    // Datos oficiales: 304 px en el celular (el menú con «Dividendos» parte el encabezado en una línea más; antes 264).
    expect(leer("app/operar/operar.css")).toContain("scroll-padding-top: 304px");
  });

  it("los comentarios de esos desplazamientos explican la suma de la barra y no citan solo el número viejo", () => {
    for (const r of ["app/_plan/plan.css", "app/datos-oficiales/datos-oficiales.css", "app/operar/operar.css"]) {
      expect(leer(r), r).toMatch(/barra del reloj/);
    }
  });
});

