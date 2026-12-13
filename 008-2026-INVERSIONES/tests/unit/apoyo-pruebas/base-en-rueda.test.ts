// El ayudante de las pruebas de integración que siembran órdenes de Trii con fechas relativas a una `base`: con la regla de
// la fecha de operación (primera rueda siguiente a la hora en que se puso la orden), una orden puesta en fin de semana o
// en festivo opera otro día y una búsqueda por `fechaOperacion` ya no la encuentra. `baseEnRueda` elige una base cuyos
// días de órdenes caen todos en rueda. Fechas ficticias de 2027, calendario armado en la prueba.
import { describe, expect, it } from "vitest";
import { fechaDeOperacion } from "@/importacion/trii/fecha-operacion";
import { leerCalendario } from "@/precios/negociacion";
import { baseEnRueda } from "../../integracion/apoyo/base-en-rueda";

const dia = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
// 2027: festivo el lunes 11 de enero (Reyes) y el lunes 8 de febrero (ficticio). El resto, hábil.
const calendario = leerCalendario([
  { dia: dia("2027-01-11"), esHabil: false },
  { dia: dia("2027-01-12"), esHabil: true },
  { dia: dia("2027-02-08"), esHabil: false },
]);
const DESFASES = [0, 10, 25] as const;
const sumar = (f: Date, n: number) => new Date(f.getTime() + n * 86_400_000);

describe("baseEnRueda", () => {
  it("deja la candidata si todos sus días de órdenes ya son de rueda", () => {
    expect(baseEnRueda(dia("2027-01-15"), DESFASES, calendario)).toEqual(dia("2027-01-15"));
  });

  it("avanza más allá de un fin de semana (candidata sábado, y el día 10 cae en martes: el 0 no es de rueda)", () => {
    const base = baseEnRueda(dia("2027-01-16"), DESFASES, calendario);
    expect(base.getTime()).toBeGreaterThan(dia("2027-01-16").getTime());
  });

  it("evita el día 10 en fin de semana (candidata miércoles: el día 10 es sábado)", () => {
    const candidata = dia("2027-01-13");
    expect(sumar(candidata, 10).getUTCDay()).toBe(6);
    const base = baseEnRueda(candidata, DESFASES, calendario);
    for (const n of DESFASES) expect(fechaDeOperacion(new Date(sumar(base, n).getTime() + 15 * 3_600_000), calendario)).toEqual({ estado: "OK", fecha: sumar(base, n) });
  });

  it("evita un festivo del calendario en cualquiera de los días", () => {
    const base = baseEnRueda(dia("2027-01-01"), [0, 10], calendario);
    expect(sumar(base, 10).getTime()).not.toBe(dia("2027-01-11").getTime());
    for (const n of [0, 10]) expect(calendario.noHabiles.has(sumar(base, n).toISOString().slice(0, 10))).toBe(false);
  });

  it("con cualquier candidata de 2027 (candidatas hasta fines de noviembre), la hora de las pruebas (10:00 a. m.) opera el mismo día de cada orden", () => {
    for (let i = 0; i < 330; i++) {
      const base = baseEnRueda(sumar(dia("2027-01-01"), i), DESFASES, calendario);
      for (const n of DESFASES) {
        const r = fechaDeOperacion(new Date(sumar(base, n).getTime() + 15 * 3_600_000), calendario);
        expect(r).toEqual({ estado: "OK", fecha: sumar(base, n) });
      }
    }
  });

  it("falla con un mensaje claro si el calendario no cubre el año de las órdenes", () => {
    expect(() => baseEnRueda(dia("2031-03-01"), DESFASES, calendario)).toThrow(/rueda/);
  });
});
