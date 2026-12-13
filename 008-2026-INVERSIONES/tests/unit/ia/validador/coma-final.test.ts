/**
 * Coma final (frente B2d): un modelo suele cerrar la última frase con «,» en lugar de «.». Es un descuido de forma:
 * al leer, si el último segmento es de texto y termina en «,» (con espacios o sin ellos), el código lo cierra con «.».
 * No toca nada más: otra puntuación final mala («;», «:», sin cierre) sigue rechazada por FORMATO.PUNTO_FINAL.
 * Las salidas son inventadas (`.ficticio.`, cifras de 2027 del arnés).
 */
import { describe, expect, it } from "vitest";
import { casosInventados } from "@/ia/evaluacion/casos";
import { leerSalida } from "@/ia/validador/leer";
import { leerSalidaV3 } from "@/ia/validador/leer-v3";
import { validarSalida } from "@/ia/validador/validar";

const seg = (...s: readonly object[]): string => JSON.stringify({ frases: [{ segmentos: s }] });
const textoDe = (cruda: string): string | undefined => leerSalida(cruda)?.frases[0]?.texto;

const caso = (id: string) => casosInventados().find((c) => c.id === id)!.paquete;

describe("coma final de la última frase", () => {
  it.each([
    ["una coma sola", [{ texto: "Valor " }, { ref: "H01" }, { texto: "," }], "Valor {H01}."],
    ["coma y espacio", [{ texto: "Valor " }, { ref: "H01" }, { texto: ", " }], "Valor {H01}."],
    ["texto que termina en coma", [{ texto: "Valor es " }, { ref: "H01" }, { texto: " y sube," }], "Valor es {H01} y sube."],
  ])("la cierra con punto: %s", (_n, segmentos, esperado) => {
    expect(textoDe(seg(...segmentos))).toBe(esperado);
  });

  it.each([
    ["punto y coma", ";"],
    ["dos puntos", ":"],
    ["sin cierre", ""],
  ])("no toca otra puntuación final: %s", (_n, cierre) => {
    expect(textoDe(seg({ texto: "Valor " }, { ref: "H01" }, { texto: cierre }))).toBe(`Valor {H01}${cierre}`);
  });

  it("no toca una coma que no es el cierre ni una frase que termina en ref", () => {
    expect(textoDe(seg({ texto: "A, " }, { ref: "H01" }, { texto: ", y" }, { ref: "H02" }))).toBe("A, {H01}, y {H02}");
    expect(textoDe(seg({ texto: "Valor " }, { ref: "H01" }))).toBe("Valor {H01}");
  });

  it.each([
    ["pero", [{ texto: "Valor es " }, { ref: "H01" }, { texto: ", pero," }], "Valor es {H01}, pero,"],
    ["y", [{ texto: "Valor es " }, { ref: "H01" }, { texto: ", y," }], "Valor es {H01}, y,"],
    ["una preposición", [{ texto: "Valor " }, { ref: "H01" }, { texto: " respecto de," }], "Valor {H01} respecto de,"],
    ["un artículo en mayúscula", [{ texto: "Valor " }, { ref: "H01" }, { texto: " y El," }], "Valor {H01} y El,"],
    ["solo una coma", [{ texto: "," }], ","],
    ["solo coma y espacios", [{ texto: " , " }], " , "],
  ])("una frase cortada no se cierra: termina en %s", (_n, segmentos, esperado) => {
    expect(textoDe(seg(...segmentos))).toBe(esperado);
  });

  it("quita el espacio antes de la coma final", () => {
    expect(textoDe(seg({ texto: "Valor " }, { ref: "H01" }, { texto: " ," }))).toBe("Valor {H01}.");
    expect(textoDe(seg({ texto: "Valor " }, { ref: "H01" }, { texto: " , " }))).toBe("Valor {H01}.");
  });

  it.each([", pero,", ", y,"])("DIARIO-12 .ficticio.: la frase cortada en «%s» sigue rechazada (FORMATO.PUNTO_FINAL)", (cierre) => {
    const cruda = seg({ texto: "La ganancia sin vender es" }, { ref: "H02" }, { texto: cierre });
    const r = validarSalida(cruda, caso("DIARIO-12"));
    expect(r.ok).toBe(false);
    expect(r.ok ? [] : r.hallazgos.map((h) => h.patron)).toContain("FORMATO.PUNTO_FINAL");
  });

  it("DIARIO-12 .ficticio.: «{H02} ,» con espacio antes de la coma ya no deja un espacio antes del punto", () => {
    const cruda = seg({ texto: "La ganancia sin vender es" }, { ref: "H02" }, { texto: ", y la ganancia por ventas es" }, { ref: "H03" }, { texto: " ," });
    expect(validarSalida(cruda, caso("DIARIO-12")).ok).toBe(true);
  });

  it("solo cierra la coma final: una doble coma no se arregla", () => {
    expect(textoDe(seg({ texto: "Valor " }, { ref: "H01" }, { texto: ",," }))).toBe("Valor {H01},.");
  });

  it("también en las listas de salida-v3 (frases y revisar)", () => {
    const f = { segmentos: [{ texto: "Dato " }, { ref: "H01" }, { texto: "," }] };
    expect(leerSalidaV3(JSON.stringify({ frases: [f], revisar: [f] }))?.revisar[0]?.texto).toBe("Dato {H01}.");
  });

  it("DIARIO-12 .ficticio.: la salida que cerraba en coma publica", () => {
    const cruda = seg({ texto: "La ganancia sin vender es" }, { ref: "H02" }, { texto: ", y la ganancia por ventas es" }, { ref: "H03" }, { texto: "," });
    expect(validarSalida(cruda, caso("DIARIO-12")).ok).toBe(true);
  });

  it("DIARIO-10 .ficticio.: la segunda frase cerraba en coma y publica", () => {
    const cruda = JSON.stringify({
      frases: [
        { segmentos: [{ texto: "La ganancia sin vender es" }, { ref: "H02" }, { texto: ", y la ganancia por ventas es" }, { ref: "H03" }, { texto: "." }] },
        { segmentos: [{ texto: "El valor de la especie" }, { ref: "H24" }, { texto: "es" }, { ref: "H25" }, { texto: ", y el peso de la especie en el portafolio es" }, { ref: "H26" }, { texto: "," }] },
      ],
    });
    expect(validarSalida(cruda, caso("DIARIO-10")).ok).toBe(true);
  });

  it.each([";", ":"])("sigue rechazada con «%s» final (FORMATO.PUNTO_FINAL)", (cierre) => {
    const cruda = seg({ texto: "La ganancia sin vender es" }, { ref: "H02" }, { texto: ", y la ganancia por ventas es" }, { ref: "H03" }, { texto: cierre });
    const r = validarSalida(cruda, caso("DIARIO-12"));
    expect(r.ok).toBe(false);
    expect(r.ok ? [] : r.hallazgos.map((h) => h.patron)).toContain("FORMATO.PUNTO_FINAL");
  });
});
