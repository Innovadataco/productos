// @vitest-environment jsdom
// HOJA-PI · el plegable «Proyección» de la hoja de vida: p5, mediana y p95 a 3, 6 y 12 meses con el abanico de proyecciones,
// el rótulo «según la historia, no es una predicción» y, sin historia suficiente, el texto y ninguna cifra. Datos inventados.
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NOTA_PROYECCION, ProyeccionHoja } from "@/app/operar/hoja/ProyeccionHoja";
import { ERROR_PROYECCION, textoSinProyeccion } from "@/app/operar/hoja/textos";
import { cop } from "@/app/tablero/formato";
import { armarProyeccionHoja, type ProyeccionHoja as DatosProyeccion } from "@/operar/hoja/proyeccion";
import { MOTIVOS_INSUFICIENTES, type Seccion } from "@/operar/hoja/tipos";
import { accion, diasHabiles, entradas, serieAleatoria, dia as diaP } from "../../proyecciones/ficticio";
import { montar, movimiento, texto, type Montaje } from "../../graficas/dom";
import { D, especieViva } from "./ficticio";

const festivos = ["2026-05-18", "2026-12-08", "2027-01-11", "2027-05-17"].map(diaP);
const cierres = serieAleatoria(diasHabiles("2026-01-05", 380, festivos), 100, 7);
const datos = especieViva({ entradas: entradas([accion("id-fict-a", 60, cierres)], { noHabiles: festivos }) });
const datosOk = armarProyeccionHoja(datos, D(131.5)) as Extract<Seccion<DatosProyeccion>, { tipo: "OK" }>;

let m: Montaje;
beforeEach(() => {
  movimiento(true);
  m = montar();
});
afterEach(() => {
  m.desmontar();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const pintar = (seccion: Seccion<DatosProyeccion>) => m.pintar(createElement(ProyeccionHoja, { seccion }));
const detalle = () => m.contenedor.querySelector<HTMLDetailsElement>("details[data-plegable=proyeccion]")!;

describe("ProyeccionHoja · con cifras", () => {
  it("es un plegable cerrado por omisión, con el título «Proyección» y el rótulo «según la historia, no es una predicción»", async () => {
    expect(datosOk.tipo).toBe("OK");
    await pintar(datosOk);
    expect(detalle().open).toBe(false);
    expect(texto(detalle().querySelector("summary"))).toBe("Proyección");
    expect(texto(detalle())).toMatch(/según la historia, no es una predicción/i);
  });

  it("dice desde qué precio parte: el precio actual", async () => {
    await pintar(datosOk);
    expect(texto(detalle().querySelector("[data-referencia]"))).toMatch(new RegExp(`^Desde el precio actual: ${cop(131.5).replace(/[$.]/g, "\\$&")}`));
  });

  it("una fila por plazo (3, 6 y 12 m) con la mediana grande y el rango p5–p95 aparte", async () => {
    await pintar(datosOk);
    const filas = [...detalle().querySelectorAll<HTMLElement>("li[data-meses]")];
    expect(filas.map((f) => f.dataset["meses"])).toEqual(["3", "6", "12"]);
    filas.forEach((f, i) => {
      const h = datosOk.valor.horizontes[i]!;
      expect(texto(f.querySelector(".hoja-meses"))).toBe(`${h.meses} m`);
      expect(texto(f.querySelector(".hoja-mediana"))).toBe(cop(h.mediana));
      expect(texto(f.querySelector(".hoja-rango"))).toBe(`${cop(h.p5)} – ${cop(h.p95)}`);
    });
  });

  it("el rango no es parte de la cifra grande (va en su propio elemento, en gris y más pequeño)", async () => {
    await pintar(datosOk);
    const fila = detalle().querySelector("li[data-meses='12']")!;
    const mediana = fila.querySelector(".hoja-mediana")!;
    const rango = fila.querySelector(".hoja-rango")!;
    expect(mediana.contains(rango)).toBe(false);
    expect(texto(mediana)).not.toContain("–");
  });

  it("pinta el abanico de proyecciones: la mediana y la banda p5–p95, y NO «lo aportado» (es un precio, no un valor)", async () => {
    await pintar(datosOk);
    const figura = detalle().querySelector("figure.g-tiempo");
    expect(figura).not.toBeNull();
    expect(figura!.querySelector("[data-serie=real]")).not.toBeNull();
    expect(figura!.querySelector("[data-serie=p50]")).not.toBeNull();
    expect(figura!.querySelector(".g-banda")).not.toBeNull();
    expect(figura!.querySelector("[data-serie=aportado]")).toBeNull();
    expect(texto(figura)).not.toMatch(/aportad/i);
    expect(texto(figura)).toContain("Hoy");
  });

  it("no recomienda ni predice: no hay palabras de compra, venta ni «pronóstico»", async () => {
    await pintar(datosOk);
    expect(texto(detalle())).not.toMatch(/\b(compre|compra|venda|vende|mantenga|pronóstico|se espera|llegará)\b/i);
  });
});

describe("ProyeccionHoja · HOJA-SEC M5 y bajos", () => {
  it("el precio actual dice a qué día corresponde (la hoja de vida de ese día, por omisión)", async () => {
    await pintar(datosOk);
    expect(texto(detalle().querySelector("[data-referencia]"))).toBe(`Desde el precio actual: ${cop(131.5)} al 15-jun-2027`);
  });

  it("y el día del precio que se le dio, si no es el de hoy", async () => {
    const ayer = armarProyeccionHoja(datos, D(131.5), new Date("2027-06-14T00:00:00Z")) as Extract<Seccion<DatosProyeccion>, { tipo: "OK" }>;
    await pintar(ayer);
    expect(texto(detalle().querySelector("[data-referencia]"))).toBe(`Desde el precio actual: ${cop(131.5)} al 14-jun-2027`);
  });

  it("la mediana y el rango van rotulados para el lector de pantalla (texto oculto a la vista, no aria-label en un span suelto)", async () => {
    await pintar(datosOk);
    for (const fila of detalle().querySelectorAll("li[data-meses]")) {
      const rotulos = [...fila.querySelectorAll(".hoja-solo-lector")].map((e) => texto(e));
      // A11Y-10: el primero dice los meses completos («3 meses») por la «3 m» visible, que va oculta al lector.
      expect(rotulos).toEqual([`${fila.getAttribute("data-meses")} meses`, "Mediana:", "Rango:"]);
      expect(fila.querySelector("[aria-label]")).toBeNull();
      // el rótulo va ANTES de su cifra, y no forma parte de ella
      expect(texto(fila.querySelector(".hoja-mediana"))).not.toContain("Mediana");
      expect(texto(fila.querySelector(".hoja-rango"))).not.toContain("Rango");
    }
  });

  it("la nota explica el rango con palabras: deja fuera el 5 % más bajo y el 5 % más alto", async () => {
    expect(NOTA_PROYECCION).toBe("Según la historia, no es una predicción. El rango deja fuera el 5 % más bajo y el 5 % más alto.");
    await pintar(datosOk);
    expect(texto(detalle().querySelector(".hoja-nota"))).toBe(NOTA_PROYECCION);
  });

  it("la serie de la historia se llama «Precio» (no «Cierre»: es el último cierre de cada mes y, hoy, el precio actual)", async () => {
    await pintar(datosOk);
    const figura = detalle().querySelector("figure.g-tiempo")!;
    const leyenda = [...figura.querySelectorAll(".g-leyenda li")].map((e) => texto(e));
    expect(leyenda.some((t) => t.includes("Precio"))).toBe(true);
    expect(leyenda.join(" ")).not.toMatch(/cierre/i);
    expect(texto(figura.querySelector("figcaption, .g-titulo, h3, h4"))).toMatch(/^Precio y proyección/);
  });

  it("H10-REV B5 · cada motivo de datos insuficientes tiene UNA redacción, la misma del renglón de la proyección (textoSinProyeccion), sin cifras (cubre los siete)", async () => {
    for (const motivo of MOTIVOS_INSUFICIENTES) {
      await pintar({ tipo: "DATOS_INSUFICIENTES", motivo });
      const t = texto(detalle().querySelector("[data-sin-cifras]"));
      expect(t).toBe(textoSinProyeccion(motivo));
      expect(t.length).toBeGreaterThan(10);
      expect(t).not.toMatch(/[0-9$]/);
    }
  });
});

describe("ProyeccionHoja · sin cifras", () => {
  it("historia corta: el texto y ninguna cifra, ni gráfica", async () => {
    await pintar({ tipo: "DATOS_INSUFICIENTES", motivo: "HISTORIA_CORTA" });
    expect(texto(detalle().querySelector("[data-sin-cifras]"))).toBe("Datos insuficientes: la historia de precios es corta");
    expect(texto(detalle())).not.toMatch(/[0-9$]/);
    expect(detalle().querySelector("figure, svg, li[data-meses]")).toBeNull();
  });

  it("sin cierres: el texto y ninguna cifra", async () => {
    await pintar({ tipo: "DATOS_INSUFICIENTES", motivo: "SIN_CIERRES" });
    expect(texto(detalle().querySelector("[data-sin-cifras]"))).toBe("Datos insuficientes: faltan cierres de Yahoo para proyectar");
    expect(texto(detalle())).not.toMatch(/[0-9$]/);
    expect(detalle().querySelector("figure, svg, li[data-meses]")).toBeNull();
  });

  it("un error de carga: el texto, sin el mensaje del sistema ni cifras", async () => {
    await pintar({ tipo: "ERROR", codigo: "CALCULO_FALLIDO" });
    expect(texto(detalle().querySelector("[data-sin-cifras]"))).toBe(ERROR_PROYECCION);
    expect(ERROR_PROYECCION).toBe("No se pudo calcular la proyección.");
    expect(texto(detalle())).not.toMatch(/[0-9$]|CALCULO_FALLIDO/);
  });

  it("cualquier otro motivo: un texto genérico, sin cifras", async () => {
    await pintar({ tipo: "SIN_POSICION" });
    expect(texto(detalle().querySelector("[data-sin-cifras]"))).toBe("Sin datos para proyectar.");
    expect(texto(detalle())).not.toMatch(/[0-9$]/);
  });

  it("también cerrado por omisión, para no distraer", async () => {
    await pintar({ tipo: "DATOS_INSUFICIENTES", motivo: "HISTORIA_CORTA" });
    expect(detalle().open).toBe(false);
  });
});
