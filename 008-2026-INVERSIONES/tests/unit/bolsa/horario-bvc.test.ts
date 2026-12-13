// Constante del horario de la BVC y regla del horario de verano de EE. UU. (reloj de la bolsa, rebanada 1).
// La regla se calcula por día; fechas ficticias de 2027 (y 2026 para el año corriente).
import { describe, expect, it } from "vitest";
import { HORARIO_BVC, esHorarioVeranoEeuu, finVeranoEeuu, horarioDelDia, inicioVeranoEeuu, veranoEeuuEnDia } from "@/bolsa/horario-bvc";
import { dia } from "./ayudas";

const m = (h: number, min: number): number => h * 60 + min;

describe("HORARIO_BVC", () => {
  it("queda alineado con Nueva York y marcado como no verificado", () => {
    expect(HORARIO_BVC.zona).toBe("America/New_York");
    expect(HORARIO_BVC.verificado).toBe(false);
    expect(HORARIO_BVC.fuente).toContain("bvc.com.co/renta-variable-descripcion-general");
    expect(HORARIO_BVC.preparacion).toEqual({ hora: 9, minuto: 15 });
    expect(HORARIO_BVC.apertura).toEqual({ hora: 9, minuto: 30 });
    expect(HORARIO_BVC.finContinuo).toEqual({ hora: 15, minuto: 55 });
    expect(HORARIO_BVC.finSubasta).toEqual({ hora: 16, minuto: 0 });
    expect(HORARIO_BVC.dia24Dic).toEqual({ apertura: { hora: 9, minuto: 15 }, cierre: { hora: 13, minuto: 0 } });
  });
});

describe("regla del verano de EE. UU.", () => {
  it("empieza el segundo domingo de marzo a las 07:00 UTC y termina el primero de noviembre a las 06:00 UTC", () => {
    expect(inicioVeranoEeuu(2027).toISOString()).toBe("2027-03-14T07:00:00.000Z");
    expect(finVeranoEeuu(2027).toISOString()).toBe("2027-11-07T06:00:00.000Z");
    expect(inicioVeranoEeuu(2026).toISOString()).toBe("2026-03-08T07:00:00.000Z");
    expect(finVeranoEeuu(2026).toISOString()).toBe("2026-11-01T06:00:00.000Z");
  });

  it("el instante exacto del cambio es el borde: un milisegundo antes, invierno; en el borde, verano", () => {
    expect(esHorarioVeranoEeuu(new Date("2027-03-14T06:59:59.999Z"))).toBe(false);
    expect(esHorarioVeranoEeuu(new Date("2027-03-14T07:00:00.000Z"))).toBe(true);
    expect(esHorarioVeranoEeuu(new Date("2027-11-07T05:59:59.999Z"))).toBe(true);
    expect(esHorarioVeranoEeuu(new Date("2027-11-07T06:00:00.000Z"))).toBe(false);
    expect(esHorarioVeranoEeuu(new Date("2027-01-15T15:00:00.000Z"))).toBe(false);
    expect(esHorarioVeranoEeuu(new Date("2027-07-15T15:00:00.000Z"))).toBe(true);
  });

  it("por día: el viernes 12-mar es invierno y el lunes 15-mar verano; el viernes 5-nov verano y el lunes 8-nov invierno", () => {
    expect(veranoEeuuEnDia(dia(2027, 3, 12))).toBe(false);
    expect(veranoEeuuEnDia(dia(2027, 3, 15))).toBe(true);
    expect(veranoEeuuEnDia(dia(2027, 11, 5))).toBe(true);
    expect(veranoEeuuEnDia(dia(2027, 11, 8))).toBe(false);
  });
});

describe("horarioDelDia (minutos desde la medianoche de Colombia)", () => {
  it("invierno: preparación 9:15, apertura 9:30, fin del continuo 15:55 y fin de la subasta 16:00", () => {
    expect(horarioDelDia(dia(2027, 2, 10))).toEqual({ preparacion: m(9, 15), apertura: m(9, 30), finContinuo: m(15, 55), finSubasta: m(16, 0) });
  });

  it("verano: todo una hora antes en hora de Colombia", () => {
    expect(horarioDelDia(dia(2027, 6, 10))).toEqual({ preparacion: m(8, 15), apertura: m(8, 30), finContinuo: m(14, 55), finSubasta: m(15, 0) });
  });

  it("24 de diciembre: de 9:15 a 13:00 hora local, sin preparación ni subasta", () => {
    expect(horarioDelDia(dia(2027, 12, 24))).toEqual({ preparacion: null, apertura: m(9, 15), finContinuo: m(13, 0), finSubasta: null });
  });
});
