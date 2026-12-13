import { describe, expect, it } from "vitest";
import { esErrorDeTrazaDeReact } from "../../e2e/apoyo/consola-react";

// U+200B: la marca de las Performance Tracks de React delante del nombre del componente.
const traza = (componente: string, marca = "\u200b") =>
  `Failed to execute 'measure' on 'Performance': '${marca}${componente}' cannot have a negative time stamp.`;

describe("esErrorDeTrazaDeReact · solo el TypeError de desarrollo de las Performance Tracks", () => {
  it("(a) el texto exacto con U+200B se ignora, sea de console.error o de pageerror", () => {
    expect(esErrorDeTrazaDeReact(traza("PaginaEdicionDecision"))).toBe(true);
    expect(esErrorDeTrazaDeReact(traza("X"))).toBe(true);
  });

  it("(b) cualquier otro error de consola sigue contando", () => {
    for (const otro of [
      "Failed to load resource: the server responded with a status of 500 (Internal Server Error)",
      "TypeError: Cannot read properties of undefined (reading 'x')",
      "Uncaught Error: Hydration failed",
      "",
      "Failed to execute 'measure' on 'Performance': 'x' has an invalid end time",
      "Failed to execute 'mark' on 'Performance': '\u200bX' cannot have a negative time stamp",
    ]) expect(esErrorDeTrazaDeReact(otro), otro).toBe(false);
  });

  it("(c) un filtro más ancho se atrapa: otro measure, sin la marca U+200B, con prefijo o con nombre vacío NO se ignoran", () => {
    expect(esErrorDeTrazaDeReact("Failed to execute 'measure' on 'Performance': 'Otra' is not a valid thing")).toBe(false);
    expect(esErrorDeTrazaDeReact(traza("PaginaX", ""))).toBe(false); // sin la marca de las pistas
    expect(esErrorDeTrazaDeReact(`Error: ${traza("PaginaX")}`)).toBe(false); // el texto debe empezar así
    expect(esErrorDeTrazaDeReact(traza(""))).toBe(false); // nombre vacío
    // Sin cola: el texto real termina en «time stamp.»; con cola, el error que va detrás no se esconde.
    expect(esErrorDeTrazaDeReact(traza("PaginaX") + " @ http://127.0.0.1:5008/x")).toBe(false);
    expect(esErrorDeTrazaDeReact(traza("PaginaX") + " TypeError: otro")).toBe(false);
    expect(esErrorDeTrazaDeReact("Failed to execute 'measure' on 'Performance': '\u200bX' cannot have a negative duration")).toBe(false);
  });
});
