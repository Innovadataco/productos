// @vitest-environment jsdom
// HOJA-PI · el plegable «Recomendaciones de la IA» de la hoja de vida: hoy, el texto claro «Sin recomendaciones todavía»; con
// datos (R-MEM), las últimas con su resultado. Datos inventados.
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pct } from "@/app/tablero/formato";
import { RecomendacionesHoja } from "@/app/operar/hoja/RecomendacionesHoja";
import { armarRecomendaciones, type RecomendacionPasada } from "@/operar/hoja/recomendaciones";
import type { Seccion } from "@/operar/hoja/tipos";
import { montar, movimiento, texto, type Montaje } from "../../graficas/dom";

type Lista = typeof armarRecomendaciones extends (...a: never[]) => Seccion<infer T> ? T : never;

let m: Montaje;
beforeEach(() => {
  movimiento(true);
  m = montar();
});
afterEach(() => {
  m.desmontar();
  vi.unstubAllGlobals();
});

const pintar = (seccion: Seccion<Lista>) => m.pintar(createElement(RecomendacionesHoja, { seccion }));
const detalle = () => m.contenedor.querySelector<HTMLDetailsElement>("details[data-plegable=recomendaciones]")!;
const rec = (o: Partial<RecomendacionPasada> & { id: string }): RecomendacionPasada => ({
  fecha: "2027-03-01", recomendacion: "ESPERAR", precioReferencia: 1000, resultado: { tipo: "PENDIENTE" }, ...o,
});

describe("RecomendacionesHoja", () => {
  it("es un plegable cerrado por omisión, titulado «Recomendaciones de la IA»", async () => {
    await pintar(armarRecomendaciones());
    expect(detalle().open).toBe(false);
    expect(texto(detalle().querySelector("summary"))).toBe("Recomendaciones de la IA");
  });

  it("hoy, vacío: el texto «Sin recomendaciones todavía» y nada más (ni lista, ni cifras)", async () => {
    await pintar(armarRecomendaciones());
    expect(texto(detalle().querySelector("[data-vacio]"))).toBe("Sin recomendaciones todavía");
    expect(detalle().querySelector("li")).toBeNull();
    expect(texto(detalle())).not.toMatch(/[0-9$]/);
  });

  it("con datos: una línea por recomendación, la más reciente arriba, con su fecha, lo que dijo y su resultado", async () => {
    const lista = armarRecomendaciones([
      rec({ id: "a", fecha: "2027-01-10", recomendacion: "ESPERAR" }),
      rec({ id: "b", fecha: "2027-05-02", recomendacion: "NO", resultado: { tipo: "MEDIDO", fechaMedicion: "2027-06-01", precioMedido: 1100, variacionPct: 10 } }),
    ]);
    await pintar(lista);
    const filas = [...detalle().querySelectorAll("li[data-recomendacion]")];
    expect(filas.map((f) => (f as HTMLElement).dataset["recomendacion"])).toEqual(["b", "a"]);
    expect(texto(filas[0]!.querySelector(".hoja-rec-fecha"))).toBe("2-may-2027");
    expect(texto(filas[0]!.querySelector(".hoja-rec-dijo"))).toBe("No");
    expect(texto(filas[0]!.querySelector(".hoja-rec-resultado"))).toBe("Precio +10,0 % al 1-jun-2027");
    expect(texto(filas[0]!.querySelector(".hoja-rec-rotulo"))).toBe("La IA dijo");
    expect(texto(filas[1]!.querySelector(".hoja-rec-resultado"))).toBe("Pendiente");
    expect(detalle().querySelector("[data-vacio]")).toBeNull();
  });

  it("HOJA-SEC M5 · el resultado dice de qué es el porcentaje (el precio) y la fila, quién habló (la IA): «La IA dijo Sí  Precio −10,0 % al …»", async () => {
    await pintar(armarRecomendaciones([rec({ id: "b", recomendacion: "SI", resultado: { tipo: "MEDIDO", fechaMedicion: "2027-05-01", precioMedido: 900, variacionPct: -10 } })]));
    const fila = detalle().querySelector("li[data-recomendacion=b]")!;
    expect(texto(fila)).toBe(`1-mar-2027 La IA dijo Sí Precio ${pct(-10)} al 1-may-2027`);
  });

  it("el resultado en verde solo si subió y en rojo solo si bajó; el pendiente, en gris", async () => {
    await pintar(armarRecomendaciones([
      rec({ id: "s", fecha: "2027-04-01", resultado: { tipo: "MEDIDO", fechaMedicion: "2027-05-01", precioMedido: 1100, variacionPct: 10 } }),
      rec({ id: "b", fecha: "2027-03-01", resultado: { tipo: "MEDIDO", fechaMedicion: "2027-05-01", precioMedido: 900, variacionPct: -10 } }),
      rec({ id: "p", fecha: "2027-02-01" }),
    ]));
    const clase = (id: string) => detalle().querySelector(`li[data-recomendacion=${id}] .hoja-rec-resultado`)!.className;
    expect(clase("s")).toContain("gain");
    expect(clase("b")).toContain("loss");
    expect(clase("p")).not.toMatch(/gain|loss/);
  });

  it("si hay más que las que caben, dice cuántas más hay", async () => {
    await pintar({ tipo: "OK", valor: { filas: [rec({ id: "a" })], omitidas: 4 } });
    expect(texto(detalle().querySelector("[data-omitidas]"))).toBe("y 4 más");
  });

  it("un error de carga: el texto con salida, sin el código del sistema", async () => {
    await pintar({ tipo: "ERROR", codigo: "LECTURA_FALLIDA" });
    expect(texto(detalle().querySelector("[data-error]"))).toBe("No se pudieron cargar las recomendaciones.");
    expect(texto(detalle())).not.toContain("LECTURA_FALLIDA");
  });

  it("cualquier otra sección sin datos se dice igual que el vacío", async () => {
    await pintar({ tipo: "DATOS_INSUFICIENTES", motivo: "SIN_CIERRES" });
    expect(texto(detalle().querySelector("[data-vacio]"))).toBe("Sin recomendaciones todavía");
  });

  it("HOJA-SEC M4 · una fila con texto prohibido («Compre…») no se pinta: solo los tres veredictos cerrados, con su texto propio", async () => {
    const buena = rec({ id: "ok", fecha: "2027-02-01", recomendacion: "SI" });
    const prohibidas = ["Compre ya", "Venda todo", "constructor", "__proto__"].map((t, i) => rec({ id: `mala${i}`, fecha: "2027-06-01", recomendacion: t as never }));
    await pintar({ tipo: "OK", valor: { filas: [...prohibidas, buena], omitidas: 0 } });
    expect([...detalle().querySelectorAll("li[data-recomendacion]")].map((f) => (f as HTMLElement).dataset["recomendacion"])).toEqual(["ok"]);
    expect(texto(detalle())).not.toMatch(/compre|venda|constructor|proto/i);
    expect(texto(detalle().querySelector(".hoja-rec-dijo"))).toBe("Sí");
  });

  it("HOJA-SEC M4 · si todas las filas son prohibidas, se dice como el vacío y no queda ni una lista ni su texto", async () => {
    await pintar({ tipo: "OK", valor: { filas: [rec({ id: "m", recomendacion: "Compre ya" as never })], omitidas: 0 } });
    expect(texto(detalle().querySelector("[data-vacio]"))).toBe("Sin recomendaciones todavía");
    expect(detalle().querySelector("ul, li")).toBeNull();
    expect(texto(detalle())).not.toMatch(/compre/i);
  });

  it("HOJA-SEC M4 · los tres veredictos se pintan con su texto: Sí, No y Esperar", async () => {
    await pintar(armarRecomendaciones([rec({ id: "1", fecha: "2027-03-03", recomendacion: "SI" }), rec({ id: "2", fecha: "2027-03-02", recomendacion: "NO" }), rec({ id: "3", fecha: "2027-03-01", recomendacion: "ESPERAR" })]));
    expect([...detalle().querySelectorAll(".hoja-rec-dijo")].map((e) => texto(e))).toEqual(["Sí", "No", "Esperar"]);
  });

  it("no aconseja nada por su cuenta: solo muestra lo que la IA dijo", async () => {
    await pintar(armarRecomendaciones());
    expect(texto(detalle())).not.toMatch(/\b(compre|venda|mantenga)\b/i);
  });
});
