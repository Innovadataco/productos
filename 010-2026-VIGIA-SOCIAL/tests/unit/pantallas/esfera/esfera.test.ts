import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { Esfera } from "@/pantallas/esfera/Esfera";

const HOJA = fileURLToPath(new URL("../../../../src/pantallas/esfera/esfera.module.css", import.meta.url));

/** Las declaraciones de la regla `.lienzo`, una por elemento. */
function declaraciones(): string[] {
  const regla = /\.lienzo\s*\{([^}]*)\}/.exec(readFileSync(HOJA, "utf8"))?.[1] ?? "";
  return regla
    .split(";")
    .map((linea) => linea.trim())
    .filter(Boolean);
}

describe("lienzo de la esfera", () => {
  test.each(["calma", "alerta", "pensando"] as const)(
    "en %s es un canvas oculto al lector de pantalla, sin texto y sin atributo style",
    (estado) => {
      const html = renderToStaticMarkup(createElement(Esfera, { estado }));

      expect(html).toMatch(/^<canvas aria-hidden="true"( class="[^"]*")?><\/canvas>$/);
      expect(html).not.toContain("style=");
    },
  );

  test.each(["position: fixed", "inset: 0", "width: 100%", "height: 100%", "z-index: -1", "pointer-events: none"])(
    "la hoja del lienzo conserva «%s»",
    (declaracion) => {
      expect(declaraciones()).toContain(declaracion);
    },
  );
});
