// @vitest-environment jsdom
// El aviso del calendario de la BVC en /datos-oficiales: lo ve el dueño (quien importa); la familia, en solo lectura, no.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DatosOficiales } from "@/app/datos-oficiales/DatosOficiales";
import { datos } from "./ficticio";

const TEXTO_2028 = "Falta el calendario BVC de 2028; las importaciones de ese año se rechazarán";

function pantalla(props: { avisosCalendario?: readonly string[]; soloLectura?: boolean }): HTMLElement {
  const raiz = document.createElement("div");
  raiz.innerHTML = renderToStaticMarkup(createElement(DatosOficiales, { datos: datos(), ...props }));
  return raiz;
}

describe("aviso del calendario BVC en /datos-oficiales", () => {
  it("muestra el texto exacto en una región de estado, antes de las series", () => {
    const raiz = pantalla({ avisosCalendario: [TEXTO_2028] });
    const aviso = raiz.querySelector('[role="status"][data-aviso="calendario-bvc"]');
    expect(aviso?.textContent?.replace(/\s+/g, " ").trim()).toBe(TEXTO_2028);
    const orden = [...raiz.querySelectorAll("main > *")].map((e) => e.getAttribute("data-aviso") ?? e.className);
    expect(orden.indexOf("calendario-bvc")).toBeGreaterThan(orden.findIndex((c) => c.includes("do-hero")));
    expect(orden.indexOf("calendario-bvc")).toBeLessThan(orden.indexOf("do-series"));
  });

  it("un aviso por año faltante", () => {
    const raiz = pantalla({ avisosCalendario: [TEXTO_2028, "Falta el calendario BVC de 2029; las importaciones de ese año se rechazarán"] });
    expect(raiz.querySelectorAll('[data-aviso="calendario-bvc"] li')).toHaveLength(2);
  });

  it("sin avisos no pinta nada", () => {
    expect(pantalla({ avisosCalendario: [] }).querySelector('[data-aviso="calendario-bvc"]')).toBeNull();
    expect(pantalla({}).querySelector('[data-aviso="calendario-bvc"]')).toBeNull();
  });
});
