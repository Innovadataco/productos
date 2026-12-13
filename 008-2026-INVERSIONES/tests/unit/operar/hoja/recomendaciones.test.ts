// HOJA-PI · el plegable «Recomendaciones de la IA» (parte pura): el tipo listo para R-MEM y, hoy, el estado vacío. Inventado.
import { describe, expect, it } from "vitest";
import {
  armarRecomendaciones, MAX_RECOMENDACIONES_HOJA, RECOMENDACIONES_HOJA_VACIAS, TEXTO_SIN_RECOMENDACIONES, TEXTO_VEREDICTO, VEREDICTOS_IA, type RecomendacionPasada,
} from "@/operar/hoja/recomendaciones";
import { prohibidasEn } from "../informe/lenguaje";
import type { Seccion } from "@/operar/hoja/tipos";

function ok<T>(s: Seccion<T>): T {
  if (s.tipo !== "OK") throw new Error(`se esperaba OK y llegó ${JSON.stringify(s)}`);
  return s.valor;
}

const rec = (o: Partial<RecomendacionPasada> & { id: string }): RecomendacionPasada => ({
  fecha: "2027-03-01", recomendacion: "ESPERAR", precioReferencia: 1000, resultado: { tipo: "PENDIENTE" }, ...o,
});

describe("recomendaciones de la IA · hoy, el estado vacío", () => {
  it("el texto claro es «Sin recomendaciones todavía»", () => {
    expect(TEXTO_SIN_RECOMENDACIONES).toBe("Sin recomendaciones todavía");
  });

  it("sin llamar con nada (hoy no existe R-MEM): OK con la lista vacía, no un error ni un 0", () => {
    expect(armarRecomendaciones()).toEqual({ tipo: "OK", valor: { filas: [], omitidas: 0 } });
    expect(ok(armarRecomendaciones([]))).toEqual(RECOMENDACIONES_HOJA_VACIAS);
  });
});

describe("recomendaciones de la IA · listo para R-MEM", () => {
  it("las más recientes arriba, sin depender del orden de entrada", () => {
    const v = ok(armarRecomendaciones([rec({ id: "a", fecha: "2027-01-10" }), rec({ id: "c", fecha: "2027-05-02" }), rec({ id: "b", fecha: "2027-03-01" })]));
    expect(v.filas.map((f) => f.id)).toEqual(["c", "b", "a"]);
  });

  it("el mismo día se ordena por id, para que no baile", () => {
    const v = ok(armarRecomendaciones([rec({ id: "b", fecha: "2027-03-01" }), rec({ id: "a", fecha: "2027-03-01" })]));
    expect(v.filas.map((f) => f.id)).toEqual(["a", "b"]);
  });

  it("solo las últimas MAX_RECOMENDACIONES_HOJA; las demás se cuentan, no se pintan", () => {
    const todas = Array.from({ length: MAX_RECOMENDACIONES_HOJA + 3 }, (_, i) => rec({ id: `r${String(i).padStart(2, "0")}`, fecha: `2027-02-${String(i + 1).padStart(2, "0")}` }));
    const v = ok(armarRecomendaciones(todas));
    expect([v.filas.length, v.omitidas]).toEqual([MAX_RECOMENDACIONES_HOJA, 3]);
    expect(v.filas[0]!.id).toBe(todas.at(-1)!.id);
  });

  it("cada una lleva su resultado: pendiente o medido con su fecha y su variación", () => {
    const medida: RecomendacionPasada = rec({ id: "m", resultado: { tipo: "MEDIDO", fechaMedicion: "2027-04-01", precioMedido: 1100, variacionPct: 10 } });
    const v = ok(armarRecomendaciones([rec({ id: "p" }), medida]));
    expect(v.filas.find((f) => f.id === "p")!.resultado).toEqual({ tipo: "PENDIENTE" });
    expect(v.filas.find((f) => f.id === "m")!.resultado).toEqual({ tipo: "MEDIDO", fechaMedicion: "2027-04-01", precioMedido: 1100, variacionPct: 10 });
  });

  it("no cambia lo que recibe (no muta la entrada)", () => {
    const entrada = [rec({ id: "b", fecha: "2027-01-01" }), rec({ id: "a", fecha: "2027-02-01" })];
    const copia = structuredClone(entrada);
    armarRecomendaciones(entrada);
    expect(entrada).toEqual(copia);
  });
});

describe("recomendaciones de la IA · HOJA-SEC M4 · lo que dijo la IA es un tipo cerrado (SÍ, NO, ESPERAR)", () => {
  it("los veredictos son SI, NO y ESPERAR, cada uno con su texto propio (no el que venga escrito)", () => {
    expect([...VEREDICTOS_IA]).toEqual(["SI", "NO", "ESPERAR"]);
    expect(TEXTO_VEREDICTO).toEqual({ SI: "Sí", NO: "No", ESPERAR: "Esperar" });
  });

  it("los textos que se pintan no dicen qué hacer: pasan el detector de lenguaje de /operar", () => {
    expect(prohibidasEn(Object.values(TEXTO_VEREDICTO).join(" "))).toEqual([]);
    expect(prohibidasEn("Compre ya")).not.toEqual([]);
  });

  it("una fila cuyo texto no es uno de los tres (un consejo, otra capitalización, algo heredado del objeto) se descarta y no cuenta como omitida", () => {
    const malas = ["Compre ya", "Esperar", "esperar", "si", "", " NO", "constructor", "__proto__", "toString", "SIN_VEREDICTO"].map((t, i) => rec({ id: `x${i}`, recomendacion: t as never }));
    const v = ok(armarRecomendaciones([...malas, rec({ id: "buena", recomendacion: "SI" })]));
    expect(v.filas.map((f) => f.id)).toEqual(["buena"]);
    expect(v.omitidas).toBe(0);
  });

  it("lo que no es texto tampoco pasa (null, número, objeto), sin romper", () => {
    const malas = [null, undefined, 7, {}, ["NO"]].map((t, i) => rec({ id: `y${i}`, recomendacion: t as never }));
    expect(ok(armarRecomendaciones(malas))).toEqual(RECOMENDACIONES_HOJA_VACIAS);
  });

  it("las descartadas no ocupan lugar entre las MAX: las buenas más recientes entran", () => {
    const buenas = Array.from({ length: MAX_RECOMENDACIONES_HOJA }, (_, i) => rec({ id: `b${i}`, fecha: `2027-01-0${i + 1}` }));
    const mala = rec({ id: "mala", fecha: "2027-12-31", recomendacion: "Compre ya" as never });
    const v = ok(armarRecomendaciones([mala, ...buenas]));
    expect(v.filas.map((f) => f.id)).toEqual(["b4", "b3", "b2", "b1", "b0"]);
    expect(v.omitidas).toBe(0);
  });
});
