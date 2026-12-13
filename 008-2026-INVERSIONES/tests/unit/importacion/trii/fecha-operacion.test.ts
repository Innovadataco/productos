// Fecha de operación de una orden de Trii a partir de la hora en que se PUSO la orden. Datos ficticios de 2027.
import { describe, expect, it } from "vitest";
import { fechaDeOperacion } from "@/importacion/trii/fecha-operacion";
import type { CalendarioBvc } from "@/precios/negociacion";
import { cot } from "../../bolsa/ayudas";

/** Solo 2027; festivos reales de 2027 que importan aquí: lunes 22-mar, lunes 5-jul y miércoles 8-dic. */
const CAL: CalendarioBvc = { noHabiles: new Set(["2027-03-22", "2027-07-05", "2027-12-08"]), aniosCubiertos: new Set([2027]) };
const dia = (r: ReturnType<typeof fechaDeOperacion>): string => (r.estado === "OK" ? r.fecha.toISOString().slice(0, 10) : `POR_VERIFICAR ${r.anio}`);

describe("fechaDeOperacion", () => {
  it("una orden puesta dentro de la rueda opera ese mismo día", () => {
    expect(dia(fechaDeOperacion(cot(2027, 2, 10, 11, 0), CAL))).toBe("2027-02-10");
    expect(dia(fechaDeOperacion(cot(2027, 2, 10, 9, 30), CAL))).toBe("2027-02-10");
    expect(dia(fechaDeOperacion(cot(2027, 2, 10, 15, 59), CAL))).toBe("2027-02-10");
  });

  it("una orden puesta antes de la apertura opera ese mismo día hábil", () => {
    expect(dia(fechaDeOperacion(cot(2027, 2, 10, 7, 45), CAL))).toBe("2027-02-10");
    expect(dia(fechaDeOperacion(cot(2027, 2, 10, 0, 5), CAL))).toBe("2027-02-10");
  });

  it("una orden puesta de noche opera en la rueda del día hábil siguiente", () => {
    expect(dia(fechaDeOperacion(cot(2027, 2, 10, 16, 0), CAL))).toBe("2027-02-11");
    expect(dia(fechaDeOperacion(cot(2027, 2, 10, 22, 30), CAL))).toBe("2027-02-11");
  });

  it("una orden de noche del jueves o viernes pasa al lunes; la del sábado y la del domingo también", () => {
    expect(dia(fechaDeOperacion(cot(2027, 2, 12, 21, 0), CAL))).toBe("2027-02-15");
    expect(dia(fechaDeOperacion(cot(2027, 2, 13, 10, 0), CAL))).toBe("2027-02-15");
    expect(dia(fechaDeOperacion(cot(2027, 2, 14, 10, 0), CAL))).toBe("2027-02-15");
  });

  it("una orden puesta en un festivo opera el primer día hábil siguiente", () => {
    expect(dia(fechaDeOperacion(cot(2027, 3, 22, 11, 0), CAL))).toBe("2027-03-23");
    expect(dia(fechaDeOperacion(cot(2027, 12, 8, 10, 30), CAL))).toBe("2027-12-09");
  });

  it("una orden de la noche anterior a un festivo salta el festivo", () => {
    expect(dia(fechaDeOperacion(cot(2027, 3, 19, 20, 0), CAL))).toBe("2027-03-23");
  });

  it("con el horario de verano de EE. UU. la rueda es de 8:30 a 15:00 COT", () => {
    // Miércoles 9-jun-2027: verano. 8:45 está dentro; 15:10 ya cerró.
    expect(dia(fechaDeOperacion(cot(2027, 6, 9, 8, 45), CAL))).toBe("2027-06-09");
    expect(dia(fechaDeOperacion(cot(2027, 6, 9, 15, 10), CAL))).toBe("2027-06-10");
    // La misma hora en invierno (miércoles 10-feb-2027) sigue dentro de la rueda.
    expect(dia(fechaDeOperacion(cot(2027, 2, 10, 15, 10), CAL))).toBe("2027-02-10");
  });

  it("la noche del 31 de diciembre pasa al año siguiente: sin calendario de ese año queda por verificar", () => {
    expect(dia(fechaDeOperacion(cot(2027, 12, 31, 21, 0), CAL))).toBe("POR_VERIFICAR 2028");
  });

  it("un año sin calendario sembrado queda por verificar, nunca supuesto", () => {
    expect(dia(fechaDeOperacion(cot(2030, 2, 10, 11, 0), CAL))).toBe("POR_VERIFICAR 2030");
  });

  it("con el calendario del año siguiente sembrado, la noche del 31 de diciembre opera el primer día hábil del año nuevo", () => {
    const cal: CalendarioBvc = { noHabiles: new Set(["2028-01-01", "2028-01-10"]), aniosCubiertos: new Set([2027, 2028]) };
    expect(dia(fechaDeOperacion(cot(2027, 12, 31, 21, 0), cal))).toBe("2028-01-03");
  });
});
