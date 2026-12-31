/** R6: con menos de dos partes no hay barra; con dos o más, la actual se marca y las otras sirven de botón. */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { ESCENARIOS, NOMBRES_ESCENARIO } from "@/app/vitrina/ejemplos.ficticio";
import { BarraDePartes, type Parte, PARTES } from "@/pantallas/ahora/BarraDePartes";
import { pintar } from "./apoyo";

const INVENTADAS: readonly Parte[] = [
  { id: "uno", texto: "Parte uno" },
  { id: "dos", texto: "Parte dos" },
];

const barra = (partes: readonly Parte[], actual: string) =>
  renderToStaticMarkup(createElement(BarraDePartes, { partes, actual, onCambiar: () => undefined }));

describe("barra de partes", () => {
  test("la lista real solo tiene «Ahora»", () => {
    expect(PARTES).toEqual([{ id: "ahora", texto: "Ahora" }]);
  });

  test.each(NOMBRES_ESCENARIO)("en %s la pantalla no pinta barra ni nombra partes que no existen", (nombre) => {
    const html = pintar(ESCENARIOS[nombre]);

    expect(html).not.toContain("<nav");
    expect(html).not.toMatch(/Responder|Memoria|Balance/);
  });

  test.each([[[]], [INVENTADAS.slice(0, 1)]])("con menos de dos partes no pinta nada (%j)", (partes) => {
    expect(barra(partes, "uno")).toBe("");
  });

  test("con dos partes pinta el nav y marca solo la actual", () => {
    const html = barra(INVENTADAS, "dos");

    expect(html).toMatch(/^<nav[^>]*aria-label="Partes"/);
    expect(html).toMatch(/<span[^>]*aria-current="page"[^>]*>Parte dos<\/span>/);
    expect(html.match(/aria-current/g)).toHaveLength(1);
  });

  test("la actual no es un botón y las demás sí", () => {
    const html = barra(INVENTADAS, "dos");

    expect(html.match(/<button type="button"/g)).toHaveLength(1);
    expect(html).toMatch(/<button type="button"[^>]*>Parte uno<\/button>/);
  });
});
