// H · el comentario de `mensajeDeEstado` («El mensaje por estado HTTP…») va justo encima de su función, no encima de otra constante (quedó huérfano al agregar ERROR_POR_CAMPO).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const fuente = readFileSync("src/app/operar/textos-simulador.ts", "utf8");

describe("textos-simulador.ts · comentarios", () => {
  it("el comentario del mensaje por estado HTTP está pegado a `mensajeDeEstado`", () => {
    expect(fuente).toMatch(/\/\*\* El mensaje por estado HTTP[^\n]*\*\/\nexport function mensajeDeEstado/);
  });
  it("el comentario de ERROR_POR_CAMPO está pegado a su constante y no hay comentarios seguidos sin su declaración", () => {
    expect(fuente).toMatch(/\/\*\* A11Y-3[^\n]*\*\/\nexport const ERROR_POR_CAMPO/);
    expect(fuente).not.toMatch(/\*\/\n\/\*\*/);
  });
});
