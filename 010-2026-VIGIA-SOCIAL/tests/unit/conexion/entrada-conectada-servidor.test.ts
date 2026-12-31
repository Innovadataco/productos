/** F4: al pintar en el servidor no hay `window`, y no se toca. */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { EntradaConectada } from "@/conexion/entrada/EntradaConectada";

describe("pintado en el servidor", () => {
  test.each([
    [{ pagina: "primera_vez" }, "Hola. Soy Vigía."],
    [{ pagina: "raiz", sesion: "ninguna" }, "Soy Vigía. Cuido"],
    [{ pagina: "raiz", sesion: "abierta_sin_cliente" }, "Es usted."],
  ] as const)("%j se pinta sin navegador", (inicio, texto) => {
    expect(typeof window).toBe("undefined");

    expect(renderToStaticMarkup(createElement(EntradaConectada, { inicio, equipo: "celular" }))).toContain(texto);
  });
});
