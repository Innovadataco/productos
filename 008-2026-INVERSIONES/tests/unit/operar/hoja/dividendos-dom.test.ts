// @vitest-environment jsdom
// El plegable «Dividendos de la empresa» de la hoja de vida PINTADO (INV-SPEC-17 / D-042): la página del emisor de la especie es un enlace con
// rel="noopener noreferrer" y target="_blank", y su rótulo visible es «el emisor» (nunca «SFC»; el token interno sigue siendo EMISOR); la referencia que no es de la SFC, de la BVC ni del
// emisor de ESA especie es texto, sin enlace. De servidor puro: se pinta con renderToStaticMarkup sobre la vista que arma armarVistaDividendos
// desde datos inventados (especies ficticias, dominios `.test`).
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { entradas, accion } from "../../proyecciones/ficticio";
import { RECHAZADAS } from "../../datos-oficiales/decretos/dominio-emisor.casos";
import { DividendosHoja } from "@/app/operar/hoja/PlegablesHoja";
import { armarVistaDividendos } from "@/app/operar/hoja/vista-plegables";
import { dia, especieViva, proximo, proximoUsd } from "./ficticio";

const DOMINIO = "emisor-ficticio.test";

function pintar(referenciaOficial: string, dominioEmisor: string | null, usd = false): HTMLElement {
  const datos = especieViva({
    entradas: entradas([accion("id-fict-a", 60, [], { movimientos: [{ fecha: dia("2027-01-04"), cantidad: 100n }] })]),
    instrumento: { ...especieViva().instrumento, dominioEmisor },
    ...(usd ? { proximosUsd: [proximoUsd({ referenciaOficial })] } : { proximos: [proximo({ referenciaOficial })] }),
  });
  const el = document.createElement("div");
  el.innerHTML = renderToStaticMarkup(createElement(DividendosHoja, { d: armarVistaDividendos(datos) }));
  return el;
}
const enlace = (el: HTMLElement) => el.querySelector<HTMLAnchorElement>("a");
const rotulo = (el: HTMLElement) => el.querySelector(".nota b")?.textContent;

describe("DividendosHoja · la referencia oficial pintada", () => {
  it.each(["https://emisor-ficticio.test/ir/aviso", "https://ir.emisor-ficticio.test/ir/aviso"])("la página del emisor (%s) es un enlace seguro y se rotula «el emisor», no SFC", (ref) => {
    const el = pintar(ref, DOMINIO);
    const a = enlace(el)!;
    expect(a.getAttribute("href")).toBe(ref);
    expect((a.getAttribute("rel") ?? "").split(" ").sort()).toEqual(["noopener", "noreferrer"]);
    expect(a.getAttribute("target")).toBe("_blank");
    expect(rotulo(el)).toBe("el emisor");
    expect(el.textContent).not.toMatch(/Fuente:\s*SFC/);
  });

  it("el enlace de otra pestaña lo dice al lector de pantalla (clase y fecha ex del decreto) y no manda el referente, como en /datos-oficiales", () => {
    for (const [ref, dominio] of [["https://ir.emisor-ficticio.test/ir/aviso", DOMINIO], ["https://www.superfinanciera.gov.co/ficticio/a", null], ["https://www.bvc.com.co/ficticio/a", null]] as const) {
      const a = enlace(pintar(ref, dominio))!;
      expect(a.getAttribute("referrerpolicy"), ref).toBe("no-referrer");
      const sr = a.querySelector(".sr");
      expect(sr, ref).not.toBeNull();
      expect(sr!.textContent, ref).toMatch(/Próximo/);
      expect(sr!.textContent, ref).toMatch(/fecha ex/i);
      expect(sr!.textContent, ref).toMatch(/otra pestaña/);
      expect((a.textContent ?? "").startsWith("referencia oficial"), ref).toBe(true);
    }
  });

  it("también el decreto en USD de la hoja", () => {
    const el = pintar("https://ir.emisor-ficticio.test/usd", DOMINIO, true);
    expect(enlace(el)?.getAttribute("href")).toBe("https://ir.emisor-ficticio.test/usd");
    expect(rotulo(el)).toBe("el emisor");
  });

  it.each([
    ["https://www.superfinanciera.gov.co/ficticio/a", "SFC"],
    ["https://www.bvc.com.co/ficticio/a", "BVC"],
  ])("%s conserva su rótulo %s y el enlace seguro, con o sin dominio en la especie", (ref, fuente) => {
    for (const dominio of [null, DOMINIO]) {
      const el = pintar(ref, dominio);
      expect(rotulo(el)).toBe(fuente);
      expect(enlace(el)?.getAttribute("rel")).toBe("noopener noreferrer");
    }
  });

  it.each(RECHAZADAS.map((c) => [c.caso, c.referencia] as const))("con el dominio de la especie NO es enlace: %s", (_caso, ref) => {
    const el = pintar(ref, DOMINIO);
    expect(enlace(el)).toBeNull();
    expect(rotulo(el)).toBe("sin fuente reconocida");
  });

  it("la especie sin dominio: el https de un emisor es texto, sin fuente reconocida", () => {
    const el = pintar("https://emisor-ficticio.test/ir/aviso", null);
    expect(enlace(el)).toBeNull();
    expect(rotulo(el)).toBe("sin fuente reconocida");
  });

  it("el dominio guardado no se pinta en ninguna parte (solo decide el enlace)", () => {
    const el = pintar("https://ejemplo-ficticio.test/x", DOMINIO);
    expect(el.innerHTML).not.toMatch(/data-dominio|dominioEmisor/);
    expect(el.textContent).not.toContain(DOMINIO);
  });
});
