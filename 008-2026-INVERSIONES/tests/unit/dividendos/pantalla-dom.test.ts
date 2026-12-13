// @vitest-environment jsdom
// El DOM de /dividendos con datos inventados: el dial (SVG con role="img", su texto accesible y SIN color de riesgo), la gráfica de barras (relleno
// liso = decretado, rayado con <pattern> = supuesto, leyenda), las tablas con su caption y sus th scope dentro de <details> cerrados, las tarjetas de Yahoo
// con «fuente no oficial» y «por verificar», el selector de horizonte como enlaces y el menú con «Dividendos». Servidor puro: sin script ni botón.
import { Prisma } from "@prisma/client";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Dial } from "@/app/dividendos/Dial";
import { Dividendos } from "@/app/dividendos/Dividendos";
import { ProyeccionBarras } from "@/app/dividendos/ProyeccionBarras";
import { aVistaDividendos } from "@/app/dividendos/serializar";
import { prohibidasEn } from "../operar/informe/lenguaje";
import { resultadosFicticios } from "./apoyo/panel.ficticio";

const raiz = (markup: string): HTMLElement => {
  const el = document.createElement("div");
  el.innerHTML = markup;
  return el;
};
const texto = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const VISTA = aVistaDividendos(resultadosFicticios("1a"));

describe("Dial", () => {
  const dial = (i: number) => raiz(renderToStaticMarkup(createElement(Dial, { dial: VISTA.dials.items[i]! })));

  it("es una imagen con su texto accesible: el valor, la escala y «informativo, sin umbral»", () => {
    const svg = dial(0).querySelector("svg")!;
    expect(svg.getAttribute("role")).toBe("img");
    expect(svg.getAttribute("aria-label")).toBe("Rentabilidad por dividendo del portafolio: 0,44 por ciento, escala de 0 a 1 por ciento; informativo, sin umbral");
    expect(svg.getAttribute("viewBox")).toBe("0 0 200 124");
  });

  it("pinta el fondo, el arco del valor y los textos del mockup: el valor, «%», «0» y el final de la escala", () => {
    const el = dial(1);
    const paths = [...el.querySelectorAll("path")];
    expect(paths.map((p) => p.getAttribute("stroke"))).toEqual(["var(--line)", "var(--gain)"]);
    expect(paths[0]!.getAttribute("d")).toBe("M20.0 100.0A80 80 0 0 1 180.0 100.0");
    expect([...el.querySelectorAll("svg text")].map((t) => texto(t))).toEqual(["0,44", "%", "0", "1 %"]);
    expect(texto(el.querySelector(".eyebrow"))).toBe("FICTICIA-A");
    expect(texto(el.querySelector(".chip"))).toBe("Informativo · sin umbral");
  });

  it("solo el dial del portafolio lleva la marca del promedio", () => {
    expect(dial(0).querySelectorAll("svg line")).toHaveLength(1);
    expect(dial(1).querySelectorAll("svg line")).toHaveLength(0);
  });

  it("es un dato informativo: ningún color de riesgo ni de alerta, ni clase de estado", () => {
    const html = [0, 1, 2, 3].map((i) => renderToStaticMarkup(createElement(Dial, { dial: VISTA.dials.items[i]! }))).join("");
    expect(html).not.toMatch(/--loss|--alto|--med|--ok|riesgo|alerta/i);
  });

  it("un valor que pasa la escala llena el dial y el texto dice el valor real", () => {
    const grande = { ...VISTA.dials.items[1]!, valor: "2,30", geometria: { ...VISTA.dials.items[1]!.geometria, escalaPct: 2.5, fraccion: 0.92, lleno: false } };
    const el = raiz(renderToStaticMarkup(createElement(Dial, { dial: grande })));
    expect([...el.querySelectorAll("svg text")].map((t) => texto(t))).toEqual(["2,30", "%", "0", "2,5 %"]);
  });
});

describe("ProyeccionBarras", () => {
  const barras = (clave: "6m" | "1a" | "2a") => raiz(renderToStaticMarkup(createElement(ProyeccionBarras, { proyeccion: aVistaDividendos(resultadosFicticios(clave)).proyeccion })));

  it("a 1 año: el decretado liso y el supuesto rayado con su <pattern>, que solo depende de la rejilla y no del color", () => {
    const el = barras("1a");
    const svg = el.querySelector("svg")!;
    expect(svg.getAttribute("role")).toBe("img");
    expect(svg.getAttribute("aria-label")).toBe(VISTA.proyeccion.aria);
    expect(el.querySelectorAll("defs pattern#rayas-1a")).toHaveLength(1);
    const rects = [...el.querySelectorAll("svg rect")].filter((r) => r.parentElement?.tagName.toLowerCase() !== "pattern");
    expect(rects.map((r) => r.getAttribute("fill"))).toEqual(["var(--gain)", "var(--gain)", "url(#rayas-1a)"]);
  });

  it("los textos de cada barra: su total y su mes", () => {
    const textos = [...barras("1a").querySelectorAll("svg text")].map((t) => texto(t));
    expect(textos).toEqual(["$ 15.000", "jul-2027", "$ 19.200", "dic-2027", "$ 17.600", "mar-2028"]);
  });

  it("con el lienzo ancho (24 meses) el SVG no se encoge bajo 11 px de letra: su ancho mínimo conserva al menos 11/12 de la escala", () => {
    const base = aVistaDividendos(resultadosFicticios("2a")).proyeccion;
    const ancho = 1278;
    const el = raiz(renderToStaticMarkup(createElement(ProyeccionBarras, { proyeccion: { ...base, ancho } })));
    const minimo = Number(/min-width:\s*(\d+)px/.exec(el.querySelector("svg")!.getAttribute("style") ?? "")?.[1]);
    expect(minimo).toBeGreaterThanOrEqual(Math.ceil((ancho * 11) / 12));
    // La letra más chica del lienzo (los totales, de 12) queda en 11 px o más a ese ancho mínimo.
    expect((12 * minimo) / ancho).toBeGreaterThanOrEqual(11);
  });

  it("la leyenda dice qué es lleno y qué es rayado", () => {
    expect(texto(barras("1a").querySelector(".leyenda"))).toBe("Decretado (lleno) Supuesto (rayado)");
  });

  it("cada horizonte lleva su propio <pattern> (ids distintos si se pintaran juntos)", () => {
    expect(barras("6m").querySelector("pattern")?.id).toBe("rayas-6m");
    expect(barras("2a").querySelector("pattern")?.id).toBe("rayas-2a");
  });

  it("sin pagos en el período no hay gráfica inventada: una nota lo dice", () => {
    const vacia = { ...VISTA.proyeccion, vacia: true, barras: [], aria: "Proyección a 1 año: sin pagos decretados ni supuestos en el período." };
    const el = raiz(renderToStaticMarkup(createElement(ProyeccionBarras, { proyeccion: vacia })));
    expect(el.querySelector("svg")).toBeNull();
    expect(texto(el.querySelector(".nota"))).toBe("No hay pagos decretados ni supuestos en este período.");
  });
});

describe("Dividendos · la pantalla", () => {
  const el = raiz(renderToStaticMarkup(createElement(Dividendos, { vista: VISTA })));

  it("el título, las dos tarjetas de arriba y el menú con «Dividendos» como pantalla actual", () => {
    expect(texto(el.querySelector("h1"))).toBe("Panel de dividendos");
    expect([...el.querySelectorAll(".g-tarj .tarjeta .grande")].map((x) => texto(x))).toEqual(["$ 71.181", "0,44 %"]);
    const actual = el.querySelector('header nav[aria-label="Secciones"] a[aria-current="page"]')!;
    expect([texto(actual), actual.getAttribute("href")]).toEqual(["Dividendos", "/dividendos"]);
  });

  it("los cuatro diales y el del portafolio primero", () => {
    expect([...el.querySelectorAll(".g-dial .dial .eyebrow")].map((x) => texto(x))).toEqual(["Portafolio", "FICTICIA-A", "FICTICIA-B", "FICTICIA-C"]);
  });

  it("el selector es una lista de enlaces sin script, con el actual marcado", () => {
    const enlaces = [...el.querySelectorAll('nav[aria-label="Periodo de la proyección"] a')];
    expect(enlaces.map((a) => [texto(a), a.getAttribute("href"), a.getAttribute("aria-current")])).toEqual([["6 meses", "?h=6m", null], ["1 año", "?h=1a", "true"], ["2 años", "?h=2a", null]]);
  });

  it("las tarjetas de Yahoo traen «Fuente no oficial», la fecha del evento y los chips; lo que cuadra en verde y lo demás «por verificar»", () => {
    const tarjetas = [...el.querySelectorAll(".g-yahoo .yc")];
    expect(tarjetas).toHaveLength(5);
    expect(tarjetas.every((t) => texto(t).includes("Fuente no oficial"))).toBe(true);
    expect(tarjetas.every((t) => /Fecha del evento: \d{1,2}-[a-z]{3}-\d{4}/.test(texto(t)))).toBe(true);
    expect(tarjetas.map((t) => [...t.classList].filter((c) => c === "ok" || c === "med"))).toEqual([["med"], ["ok"], ["med"], ["med"], ["med"]]);
    expect(texto(el.querySelector(".g-yahoo"))).toContain("por verificar");
    expect(texto(el.querySelector(".g-yahoo .yc .chip.s-ok"))).toBe("✓ Cuadra con el decreto");
  });

  it("las tablas viven dentro de <details> cerrados, con caption, th scope y la columna «Fecha del evento (Yahoo; suele ser la fecha ex)»", () => {
    const detalles = [...el.querySelectorAll("details")];
    expect(detalles.length).toBeGreaterThanOrEqual(3);
    expect(detalles.every((d) => !d.hasAttribute("open"))).toBe(true);
    const tablas = [...el.querySelectorAll("table")];
    expect(tablas.length).toBeGreaterThanOrEqual(3);
    for (const t of tablas) {
      expect(t.querySelector("caption"), "caption").not.toBeNull();
      expect([...t.querySelectorAll("thead th")].every((th) => th.getAttribute("scope") === "col")).toBe(true);
      expect(t.closest("details"), "dentro de details").not.toBeNull();
    }
    expect(texto(el)).toContain("Fecha del evento (Yahoo; suele ser la fecha ex)");
  });

  it("las advertencias del supuesto y de Yahoo, y nada de «Propuesta»", () => {
    const t = texto(el);
    expect(t).toContain("Supuesto, no decretado: se repite el último decreto de cada especie en la misma época del año.");
    expect(t).toContain("Los supuestos no son una predicción ni una promesa de pago.");
    expect(t).toContain("Yahoo no es fuente oficial; los controles no descartan nada solos: marcan para revisar.");
    expect(t).not.toMatch(/Propuesta|no construida/);
  });

  it("cada <details> tiene su propio resumen (un lector de pantalla los distingue)", () => {
    const resumenes = [...el.querySelectorAll("details > summary")].map((x) => texto(x));
    expect(resumenes).toEqual(["Ver el detalle de lo pagado", "Ver el detalle del historial de Yahoo", "Ver el detalle de la proyección"]);
    expect(new Set(resumenes).size).toBe(resumenes.length);
  });

  it("los puntos de anclaje de las pruebas e2e son roles y data-testid, no clases", () => {
    const ids = (id: string) => el.querySelectorAll(`[data-testid="${id}"]`).length;
    expect([ids("dial"), ids("tarjeta-yahoo"), ids("grafica"), ids("leyenda"), ids("rayas")]).toEqual([4, 5, 1, 1, 1]);
    expect(el.querySelectorAll('[data-testid="chip-ok"]').length).toBeGreaterThan(0);
    expect(el.querySelectorAll('[data-testid="chip-verificar"]').length).toBeGreaterThan(0);
  });

  it("sin script, botón ni formulario: es de servidor y no hay nada que hidratar", () => {
    expect(el.querySelectorAll("script, button, form, input")).toHaveLength(0);
  });

  it("sin lenguaje de consejo en nada de lo pintado", () => {
    expect(prohibidasEn(texto(el))).toEqual([]);
  });
});

describe("DIV-USD · el bloque de decretos en USD", () => {
  const conUsd = aVistaDividendos({
    ...resultadosFicticios("1a"),
    decretosEnUsd: [{ id: "usd-1", instrumentoId: "id-fict-a", cuota: 1, valorPorAccionUsd: new Prisma.Decimal("0.2"), fechaAnuncio: new Date("2027-05-01T00:00:00Z"), fechaEx: new Date("2027-08-10T00:00:00Z"), fechaPago: new Date("2027-08-20T00:00:00Z") }],
  });
  const pagina = (v: typeof VISTA) => raiz(renderToStaticMarkup(createElement(Dividendos, { vista: v })));

  it("sin decretos en USD no se pinta nada de USD", () => {
    expect(pagina(VISTA).querySelector("#t-usd")).toBeNull();
    expect(texto(pagina(VISTA))).not.toMatch(/US\$/);
  });

  it("con decretos en USD: su título, su tabla con caption y th scope, el valor con unidad y la nota", () => {
    const el = pagina(conUsd);
    expect(texto(el.querySelector("h2#t-usd"))).toBe("Decretos en USD");
    const tabla = el.querySelector('section[aria-labelledby="t-usd"] table')!;
    expect(tabla.querySelector("caption")).not.toBeNull();
    expect([...tabla.querySelectorAll("thead th")].map((th) => th.getAttribute("scope"))).toEqual(Array(5).fill("col"));
    expect(texto(tabla.querySelector("tbody tr"))).toContain("US$ 0,20");
    expect(texto(el.querySelector('section[aria-labelledby="t-usd"]'))).toContain("en USD, no se convierte");
  });
});
