// @vitest-environment jsdom
/** Las páginas de error: qué dicen, a dónde va el foco y que no cuentan qué falló. */
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import ErrorGeneral from "@/app/error";
import ErrorDelArmazon from "@/app/global-error";

vi.mock("geist/font/sans", () => ({ GeistSans: { variable: "letra" } }));

beforeEach(() => void vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true));
afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

test("dice que falló, ofrece intentar otra vez y pasa el foco al título", () => {
  const contenedor = document.body.appendChild(document.createElement("div"));
  const raiz = createRoot(contenedor);
  act(() => raiz.render(createElement(ErrorGeneral)));

  expect(contenedor.textContent).toBe("Algo falló de mi lado.Intentar otra vez");
  expect(document.activeElement).toBe(contenedor.querySelector("h1"));
  act(() => raiz.unmount());
});

test("la del armazón trae su documento, en español y sin estilos en línea", () => {
  const html = renderToStaticMarkup(createElement(ErrorDelArmazon));

  expect(html).toMatch(/^<html lang="es-CO">/);
  expect(html).toContain("<title>Vigía Social</title>");
  expect(html).toContain('<meta name="viewport" content="width=device-width, initial-scale=1"/>');
  expect(html).toContain("Algo falló de mi lado.");
  expect(html).not.toContain("style=");
});
