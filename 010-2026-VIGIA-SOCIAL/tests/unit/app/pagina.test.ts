import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import RootLayout, { metadata } from "@/app/layout";
import Pagina from "@/app/page";

describe("pantalla base", () => {
  test("el documento es es-CO, se titula Vigía Social, no se indexa y no pide favicon", () => {
    const html = renderToStaticMarkup(createElement(RootLayout, null, "contenido"));
    expect(html).toContain('<html lang="es-CO">');
    expect(html).toContain("<body>contenido</body>");
    expect(metadata).toMatchObject({
      title: "Vigía Social",
      robots: { index: false, follow: false },
      icons: { icon: "data:," },
    });
  });

  test("la página muestra el nombre y el estado de la base", () => {
    expect(renderToStaticMarkup(createElement(Pagina))).toBe("<main><h1>Vigía Social</h1><p>Base en construcción</p></main>");
  });
});
