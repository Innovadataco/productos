import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { Esfera } from "@/pantallas/esfera/Esfera";

describe("lienzo de la esfera", () => {
  test.each(["calma", "alerta", "pensando"] as const)(
    "en %s es un canvas oculto al lector de pantalla, sin texto y sin capturar el puntero",
    (estado) => {
      const html = renderToStaticMarkup(createElement(Esfera, { estado }));

      expect(html).toMatch(/^<canvas aria-hidden="true" style="[^"]*"><\/canvas>$/);
      expect(html).toContain("position:fixed");
      expect(html).toContain("pointer-events:none");
    },
  );
});
