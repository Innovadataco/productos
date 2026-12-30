/** El catálogo cerrado de parámetros: claves, omisiones documentadas y validadores. Valores inventados. */
import { describe, expect, test } from "vitest";
import { CATALOGO, definicionDe } from "@/parametros/catalogo";

const HORAS_POR_DIA = 24;
const MINUTOS_POR_DIA = 60 * HORAS_POR_DIA;
const RETENCION_MAXIMA = 30 * HORAS_POR_DIA;

describe("catálogo de parámetros", () => {
  test("es esta lista, con su omisión y su variable de entorno", () => {
    expect(Object.entries(CATALOGO).map(([clave, p]) => [clave, p.omision, p.variable])).toEqual([
      ["intervalo_lectura_min", 5, "VIGIA_INTERVALO_LECTURA_MIN"],
      ["zona_horaria", "America/Bogota", "VIGIA_ZONA_HORARIA"],
      ["retencion_texto_horas", 72, "VIGIA_RETENCION_TEXTO_HORAS"],
    ]);
  });

  test("cada omisión pasa su propio validador", () => {
    for (const p of Object.values(CATALOGO)) expect(p.validar(p.omision)).toBe(p.omision);
  });

  test.each([
    ["intervalo_lectura_min", [1, MINUTOS_POR_DIA]],
    ["retencion_texto_horas", [1, RETENCION_MAXIMA]],
    ["zona_horaria", ["UTC", "Europe/Madrid", "America/Argentina/Buenos_Aires"]],
  ] as const)("%s acepta sus límites", (clave, valores) => {
    for (const valor of valores) expect(definicionDe(clave).validar(valor)).toBe(valor);
  });

  const malosEnteros = [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, "5", null, undefined, [], {}, true];
  test.each([
    ["intervalo_lectura_min", [...malosEnteros, MINUTOS_POR_DIA + 1]],
    ["retencion_texto_horas", [...malosEnteros, RETENCION_MAXIMA + 1]],
    ["zona_horaria", ["", "Marte/Olimpo", "America/Bogota ", "'; DROP TABLE parametro; --", "+05:00", 5, null, undefined]],
  ] as const)("%s rechaza lo que no vale", (clave, valores) => {
    for (const valor of valores) expect(() => definicionDe(clave).validar(valor), String(valor)).toThrow();
  });

  test("el texto de una variable de entorno se convierte sin adivinar", () => {
    const entero = definicionDe("intervalo_lectura_min");
    expect(entero.validar(entero.desdeTexto("7"))).toBe(7);
    for (const texto of ["7.5", " 7", "7min", "0x7", "-7", "1e1"]) {
      expect(() => entero.validar(entero.desdeTexto(texto)), texto).toThrow();
    }
  });

  test.each(["no_existe", "toString", "__proto__", ""])("la clave «%s» no está en el catálogo", (clave) => {
    expect(() => definicionDe(clave as never)).toThrow(/no está en el catálogo/);
  });
});
