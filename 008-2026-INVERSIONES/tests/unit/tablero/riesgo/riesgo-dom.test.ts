// @vitest-environment jsdom
// «Riesgo y puntos para revisar» en el tablero (BORRADO de /analisis): una sección PLEGADA y minimalista, de solo lectura, con la
// concentración, la volatilidad del portafolio, la matriz de correlación, el efecto de una caída, «Para revisar» (cada punto con su
// umbral a la vista) y los avisos de la historia de precios. Con el panel cerrado se ve cuántos puntos hay. Datos inventados.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { observaciones } from "@/analisis/observaciones";
import { conLlave, Riesgo } from "@/app/tablero/riesgo/Riesgo";
import { aVistaRiesgo, type VistaRiesgo } from "@/app/tablero/riesgo/vista";
import { analisis, analisisConTodo, especie, HOY, riesgo } from "../../analisis/fixtures/analisis.ficticio";
import { D, dia } from "../../analisis/fixtures/portafolio.ficticio";

const texto = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const NOMBRES = new Map(["FICTICIA-A", "FICTICIA-B", "FICTICIA-C", "FICTICIA-D"].map((id, k) => [id, `FICT${k}`]));

function vistaConTodo(): VistaRiesgo {
  const { a, reglas } = analisisConTodo();
  return aVistaRiesgo({ analisis: a, observaciones: observaciones(a, { reglas }, dia(HOY)), nombres: NOMBRES });
}
function pintar(riesgoVista: VistaRiesgo | null): HTMLElement {
  const raiz = document.createElement("div");
  raiz.innerHTML = renderToStaticMarkup(createElement(Riesgo, { riesgo: riesgoVista }));
  return raiz;
}
const panel = (r: HTMLElement) => r.querySelector("details#riesgo")!;

describe("la sección: plegada, con la cuenta a la vista", () => {
  it("es un <details> con id «riesgo», cerrado por omisión", () => {
    const p = panel(pintar(vistaConTodo()));
    expect(p.getAttribute("data-plegable")).toBe("riesgo");
    expect(p.hasAttribute("open")).toBe(false);
  });

  it("el resumen del <summary> dice cuántos puntos hay para revisar (uno, varios o ninguno)", () => {
    const v = vistaConTodo();
    expect(texto(panel(pintar(v)).querySelector("summary"))).toBe(`Riesgo y puntos para revisar · ${v.puntos.length} puntos`);
    expect(texto(panel(pintar({ ...v, puntos: v.puntos.slice(0, 1) })).querySelector("summary"))).toBe("Riesgo y puntos para revisar · 1 punto");
    expect(texto(panel(pintar({ ...v, puntos: [] })).querySelector("summary"))).toBe("Riesgo y puntos para revisar · ningún punto");
  });

  it("si el riesgo no se pudo calcular (null) lo dice con una salida, sin cifras inventadas", () => {
    const p = panel(pintar(null));
    expect(texto(p.querySelector("summary"))).toBe("Riesgo y puntos para revisar · no se pudo calcular");
    expect(texto(p)).toContain("No se pudo calcular el riesgo del portafolio. Intente de nuevo en unos minutos.");
    expect(p.querySelectorAll("table, ul")).toHaveLength(0);
  });
});

describe("el contenido", () => {
  const r = pintar({ ...vistaConTodo(), avisos: ["FICT0: el 2021-06-04 el precio cambió más de lo que cabe en un día sin un evento registrado."] });
  const titulos = [...r.querySelectorAll("h2")].map(texto);

  it("«Para revisar» primero, con cada punto y su umbral; después los avisos, la concentración, la volatilidad, la correlación y el efecto de una caída", () => {
    expect(titulos).toEqual(["Para revisar", "Avisos de la historia de precios", "Composición", "Concentración", "Volatilidad anual de precios diarios del portafolio", "Correlación", "Efecto de una caída"]);
    const puntos = [...r.querySelectorAll("ul.riesgo-puntos li")];
    expect(puntos.length).toBeGreaterThan(5);
    for (const li of puntos) expect(texto(li.querySelector(".riesgo-umbral"))).toMatch(/^umbral: /);
  });

  it("sin puntos ni avisos: «Ningún dato cruza hoy un umbral del catálogo.» y no hay sección de avisos", () => {
    const sin = pintar({ ...vistaConTodo(), puntos: [], avisos: [] });
    expect(texto(sin)).toContain("Ningún dato cruza hoy un umbral del catálogo.");
    expect([...sin.querySelectorAll("h2")].map(texto)).not.toContain("Avisos de la historia de precios");
  });

  it("la matriz de correlación va en una caja desplazable con nombre que el teclado puede enfocar, con encabezados de columna y fila", () => {
    const t = r.querySelector("table")!;
    const caja = t.parentElement!;
    expect(caja.getAttribute("role")).toBe("region");
    expect(caja.getAttribute("tabindex")).toBe("0");
    expect(caja.getAttribute("aria-label")).toBe("Matriz de correlación");
    expect(t.querySelector("caption.sr")).not.toBeNull();
    expect([...t.querySelectorAll("thead th")].every((h) => h.getAttribute("scope") === "col")).toBe(true);
    expect([...t.querySelectorAll("tbody th")].every((h) => h.getAttribute("scope") === "row")).toBe(true);
  });

  it("sin matriz (sin historia común) lo dice con palabras", () => {
    const sin = pintar({ ...vistaConTodo(), portafolio: { ...vistaConTodo().portafolio, matriz: null } });
    expect(texto(sin)).toContain("Sin correlación: no hay historia común suficiente.");
    expect(sin.querySelector("table")).toBeNull();
  });

  it("sin especies con caída: «Sin especies con historia propia.»", () => {
    const sin = pintar(aVistaRiesgo({ analisis: analisis({ especies: [especie("FICTICIA-A")], riesgo: riesgo(["FICTICIA-A"], [[1]]) }), observaciones: [], nombres: NOMBRES }));
    expect(texto(sin)).toContain("Sin especies con historia propia.");
  });

  it("las notas: la volatilidad no es la de los escenarios de Proyecciones, y el sistema no recomienda comprar ni vender", () => {
    expect(texto(r)).toContain("no es la de los escenarios de Proyecciones");
    expect(texto(r)).toContain("no recomienda comprar ni vender");
    expect(texto(r)).toContain("la decisión es suya");
  });
});

describe("solo lectura, claves y ids", () => {
  const r = pintar(vistaConTodo());

  it("sin formularios, botones ni campos", () => {
    expect(r.querySelectorAll("form, button, input, select, textarea")).toHaveLength(0);
  });

  it("los ids no chocan con los del tablero (prefijo riesgo-)", () => {
    const ids = [...r.querySelectorAll("[id]")].map((e) => e.id);
    expect(ids.filter((i) => i !== "riesgo").every((i) => i.startsWith("riesgo-"))).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("dos especies con el mismo nombre no repiten llave: las filas de la matriz usan el id", () => {
    const nombres = new Map([["FICTICIA-A", "Acciones"], ["FICTICIA-B", "Acciones"]]);
    const a = analisis({ especies: [especie("FICTICIA-A"), especie("FICTICIA-B")], riesgo: riesgo(["FICTICIA-A", "FICTICIA-B"], [[1, 0.37], [0.37, 1]]) });
    const dos = pintar(aVistaRiesgo({ analisis: a, observaciones: [], nombres }));
    expect(dos.querySelectorAll("tbody tr")).toHaveLength(2);
  });
});

describe("la línea de composición dentro del plegado (acciones, fondo y total)", () => {
  const FONDO = "FICTICIA-FIC";
  const PROC = { dia: "2021-06-11", traidoEn: "2021-06-13 07:41", fuente: "sfc:ficticio" };
  const conFondo = { valorTotal: D("52524.74"), pesoAcciones: 0.0878, fondos: [{ instrumentoId: FONDO, valor: D("47911.47"), dia: "2021-06-11", peso: 0.9122 }] };
  const nombres = new Map([...NOMBRES, [FONDO, "Fondo ficticio"]]);
  const composicion = (r: HTMLElement) => panel(r).querySelector(".riesgo-cuerpo .riesgo-composicion");

  it("sin fondo: dentro del <details> solo la fila de acciones, sin total", () => {
    const c = composicion(pintar(vistaConTodo()))!;
    expect(c).not.toBeNull();
    expect(texto(c.querySelector("h2"))).toBe("Composición");
    expect([...c.querySelectorAll("li")].map(texto)).toEqual(["Acciones: $ 4.613"]);
  });

  it("con fondo: Acciones y Fondo con valor y peso, la procedencia del valor de unidad (FechaDato), el Total y la nota", () => {
    const v = aVistaRiesgo({ analisis: analisis({ conFondo }), observaciones: [], nombres, fondos: { sinValor: [], procedencias: new Map([[FONDO, PROC]]) } });
    const c = composicion(pintar(v))!;
    const filas = [...c.querySelectorAll("li")];
    expect(texto(filas[0])).toBe("Acciones: $ 4.613 · 8,8 %");
    expect(texto(filas[1])).toContain("Fondo ficticio: $ 47.911 · 91,2 %");
    expect(filas[1]!.querySelector(".fecha-dato time")).not.toBeNull();
    expect(texto(filas[1])).toContain("Valor de unidad");
    expect(texto(filas[2])).toBe("Total: $ 52.525");
    expect(texto(c)).toContain("solo de las acciones");
  });

  it("con un fondo sin valor: la nota de aviso lo nombra", () => {
    const v = aVistaRiesgo({ analisis: analisis(), observaciones: [], nombres, fondos: { sinValor: [FONDO], procedencias: new Map() } });
    expect(texto(composicion(pintar(v))!.querySelector("p.nota.aviso"))).toBe("Sin un valor en pesos hasta hoy (no se suman): Fondo ficticio.");
  });

  it("sin riesgo calculable (null) no hay composición", () => {
    expect(composicion(pintar(null))).toBeNull();
  });
});

describe("encabezados y fecha del dato (M3, M4)", () => {
  const composicion = (r: HTMLElement) => panel(r).querySelector(".riesgo-cuerpo .riesgo-composicion");
  it("M3 · dentro del plegable no hay h3 (el <summary> hace de título y no cuenta como encabezado): sus partes son h2", () => {
    const r = pintar(vistaConTodo());
    expect(r.querySelectorAll("h3")).toHaveLength(0);
    expect(r.querySelectorAll("h2").length).toBeGreaterThanOrEqual(6);
  });

  it("M3 · cada lista se nombra por el encabezado que la precede (aria-labelledby apunta a un h2 que existe)", () => {
    const r = pintar(vistaConTodo());
    for (const lista of r.querySelectorAll("[aria-labelledby]")) expect(r.querySelector(`h2#${lista.getAttribute("aria-labelledby")}`), lista.getAttribute("aria-labelledby")!).not.toBeNull();
  });

  it("M4 · dice la fecha de los cierres con que se calculó (el mismo FechaDato), con los días hábiles de atraso", () => {
    const base = vistaConTodo();
    const procedencia = { masVieja: { dia: "2021-06-04", traidoEn: "2021-06-04 18:04", fuente: "yahoo", habilesAtras: 3 }, masReciente: "2021-06-11", mezcladas: true, fuentes: ["yahoo"] };
    const r = pintar({ ...base, composicion: { ...base.composicion, procedenciaAcciones: procedencia } });
    const c = composicion(r)!;
    expect(texto(c.querySelector(".fecha-dato"))).toMatch(/^Cierre más antiguo .*4.*jun.*Yahoo/);
    expect(texto(c.querySelector(".fecha-dato"))).toContain("dato de hace 3 días hábiles");
    expect(texto(c.querySelector(".fecha-dato"))).toContain("Cierres de fechas distintas");
    expect(c.querySelectorAll("time").length).toBeGreaterThan(0);
  });

  it("M4 · sin procedencia no pinta ninguna nota de fecha", () => {
    expect(composicion(pintar(vistaConTodo()))!.querySelector(".fecha-dato")).toBeNull();
  });
});

describe("llaves de las listas (BAJO de la revisión)", () => {
  it("conLlave: el texto es la llave; un texto repetido lleva su número y las llaves son únicas", () => {
    expect(conLlave(["a", "b", "a", "a"]).map((x) => x.llave)).toEqual(["a", "b", "a#2", "a#3"]);
    expect(conLlave([])).toEqual([]);
  });

  it("dos avisos con el mismo texto se pintan los dos, sin advertencia de llaves repetidas de React", () => {
    const registro = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const r = pintar({ ...vistaConTodo(), avisos: ["igual", "igual"] });
    expect([...r.querySelectorAll("ul[aria-labelledby=riesgo-avisos] li")].map(texto)).toEqual(["igual", "igual"]);
    expect(registro).not.toHaveBeenCalled();
    registro.mockRestore();
  });
});
