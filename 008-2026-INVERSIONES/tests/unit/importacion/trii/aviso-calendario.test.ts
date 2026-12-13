// Aviso del calendario de la BVC (pedido por Fábrica): desde el 1-nov del año anterior, si calendario_bvc no cubre el año
// siguiente, se avisa que las importaciones de ese año se rechazarán. Función pura: el «hoy» (Bogotá) y los años cubiertos entran.
import { describe, expect, it } from "vitest";
import { avisosCalendarioBvc, textoFaltaCalendario } from "@/importacion/trii/aviso-calendario";

const dia = (iso: string) => new Date(`${iso}T00:00:00Z`);
const COBERTURA_2022_2027 = new Set([2022, 2023, 2024, 2025, 2026, 2027]);
const TEXTO_2028 = "Falta el calendario BVC de 2028; las importaciones de ese año se rechazarán";

describe("avisosCalendarioBvc", () => {
  it("el texto es el pedido, con el año", () => {
    expect(textoFaltaCalendario(2028)).toBe(TEXTO_2028);
  });

  it("31-oct-2027 sin 2028: no avisa", () => {
    expect(avisosCalendarioBvc(dia("2027-10-31"), COBERTURA_2022_2027)).toEqual([]);
  });

  it("1-nov-2027 sin 2028: avisa", () => {
    expect(avisosCalendarioBvc(dia("2027-11-01"), COBERTURA_2022_2027)).toEqual([TEXTO_2028]);
  });

  it("con 2028 sembrado: no avisa", () => {
    expect(avisosCalendarioBvc(dia("2027-11-01"), new Set([...COBERTURA_2022_2027, 2028]))).toEqual([]);
    expect(avisosCalendarioBvc(dia("2027-12-31"), new Set([...COBERTURA_2022_2027, 2028]))).toEqual([]);
  });

  it("15-ene-2028 sin 2028: avisa también (el año en curso ya es el que falta)", () => {
    expect(avisosCalendarioBvc(dia("2028-01-15"), COBERTURA_2022_2027)).toEqual([TEXTO_2028]);
  });

  it("15-nov-2028 sin 2028 ni 2029: avisa de los dos, en orden", () => {
    expect(avisosCalendarioBvc(dia("2028-11-15"), COBERTURA_2022_2027)).toEqual([TEXTO_2028, textoFaltaCalendario(2029)]);
  });

  it("calendario vacío en 2026: avisa del año en curso, y del siguiente desde el 1-nov", () => {
    expect(avisosCalendarioBvc(dia("2026-06-01"), new Set())).toEqual([textoFaltaCalendario(2026)]);
    expect(avisosCalendarioBvc(dia("2026-11-28"), new Set())).toEqual([textoFaltaCalendario(2026), textoFaltaCalendario(2027)]);
  });

  it("hoy 28-nov-2026 con 2022-2027: no avisa", () => {
    expect(avisosCalendarioBvc(dia("2026-11-28"), COBERTURA_2022_2027)).toEqual([]);
  });
});
