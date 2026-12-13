// Estado de la bolsa a partir de un instante UTC inyectado y un calendario ficticio (rebanadas 2 a 5).
import { describe, expect, it } from "vitest";
import { estadoBolsa, type EstadoBolsa } from "@/bolsa/estado-bolsa";
import { CALENDARIO_2027, SIN_FESTIVOS_2027, cot } from "./ayudas";

const aCot = (e: EstadoBolsa & { tipo: "CERRADA" }): string | null =>
  e.abre === null ? null : `${e.abre.dia.toISOString().slice(0, 10)} ${Math.floor(e.abre.minutosCot / 60)}:${String(e.abre.minutosCot % 60).padStart(2, "0")}`;

describe("invierno (miércoles 10-feb-2027)", () => {
  const e = (h: number, mi: number, s = 0): EstadoBolsa => estadoBolsa(cot(2027, 2, 10, h, mi, s), CALENDARIO_2027);

  it("antes de las 9:15 está cerrada y abre hoy a las 9:30", () => {
    const x = e(9, 14, 59);
    expect(x.tipo).toBe("CERRADA");
    if (x.tipo === "CERRADA") {
      expect(x.motivo).toBe("FUERA_DE_HORARIO");
      expect(aCot(x)).toBe("2027-02-10 9:30");
    }
  });

  it("de 9:15 a 9:29 es preparación y abre a las 9:30", () => {
    const x = e(9, 29);
    expect(x.tipo).toBe("PREPARACION");
    if (x.tipo === "PREPARACION") {
      expect(x.abreEn.toISOString()).toBe(cot(2027, 2, 10, 9, 30).toISOString());
      expect(x.minutosFaltan).toBe(1);
    }
    expect(e(9, 15).tipo).toBe("PREPARACION");
  });

  it("a las 9:30 abre y a las 15:54 sigue abierta", () => {
    const a = e(9, 30);
    expect(a.tipo).toBe("ABIERTA");
    if (a.tipo === "ABIERTA") expect(a.minutosFaltan).toBe(385);
    const b = e(15, 54);
    expect(b.tipo).toBe("ABIERTA");
    if (b.tipo === "ABIERTA") {
      expect(b.minutosFaltan).toBe(1);
      expect(b.cierraEn.toISOString()).toBe(cot(2027, 2, 10, 15, 55).toISOString());
    }
  });

  it("los minutos que faltan se redondean hacia arriba", () => {
    const x = e(15, 42, 1);
    expect(x.tipo === "ABIERTA" && x.minutosFaltan).toBe(13);
    const y = e(15, 42, 0);
    expect(y.tipo === "ABIERTA" && y.minutosFaltan).toBe(13);
    const z = e(15, 54, 30);
    expect(z.tipo === "ABIERTA" && z.faltanMs).toBe(30_000);
  });

  it("de 15:55 a 15:59 es subasta que termina hacia las 16:00", () => {
    const x = e(15, 55);
    expect(x.tipo).toBe("SUBASTA");
    if (x.tipo === "SUBASTA") expect(x.terminaHacia.toISOString()).toBe(cot(2027, 2, 10, 16, 0).toISOString());
    expect(e(15, 59, 59).tipo).toBe("SUBASTA");
  });

  it("a las 16:00 cierra y abre mañana a las 9:30", () => {
    const x = e(16, 0);
    expect(x.tipo).toBe("CERRADA");
    if (x.tipo === "CERRADA") {
      expect(x.motivo).toBe("FUERA_DE_HORARIO");
      expect(aCot(x)).toBe("2027-02-11 9:30");
    }
  });
});

describe("bordes del horario de verano de EE. UU.", () => {
  it("el viernes 12-mar-2027 abre a las 9:30 COT y el viernes a las 16:30 dice que abre el lunes 15 a las 8:30", () => {
    expect(estadoBolsa(cot(2027, 3, 12, 9, 29), CALENDARIO_2027).tipo).toBe("PREPARACION");
    expect(estadoBolsa(cot(2027, 3, 12, 9, 30), CALENDARIO_2027).tipo).toBe("ABIERTA");
    const x = estadoBolsa(cot(2027, 3, 12, 16, 30), CALENDARIO_2027);
    expect(x.tipo).toBe("CERRADA");
    if (x.tipo === "CERRADA") expect(aCot(x)).toBe("2027-03-15 8:30");
  });

  it("el lunes 15-mar-2027 ya abre a las 8:30 COT y cierra a las 14:55", () => {
    expect(estadoBolsa(cot(2027, 3, 15, 8, 29), CALENDARIO_2027).tipo).toBe("PREPARACION");
    expect(estadoBolsa(cot(2027, 3, 15, 8, 30), CALENDARIO_2027).tipo).toBe("ABIERTA");
    expect(estadoBolsa(cot(2027, 3, 15, 14, 54), CALENDARIO_2027).tipo).toBe("ABIERTA");
    expect(estadoBolsa(cot(2027, 3, 15, 14, 55), CALENDARIO_2027).tipo).toBe("SUBASTA");
    expect(estadoBolsa(cot(2027, 3, 15, 15, 0), CALENDARIO_2027).tipo).toBe("CERRADA");
  });

  it("noviembre: el viernes 5 abre a las 8:30 y a las 16:30 dice que abre el lunes 8 a las 9:30", () => {
    expect(estadoBolsa(cot(2027, 11, 5, 8, 30), CALENDARIO_2027).tipo).toBe("ABIERTA");
    const x = estadoBolsa(cot(2027, 11, 5, 16, 30), CALENDARIO_2027);
    expect(x.tipo).toBe("CERRADA");
    if (x.tipo === "CERRADA") expect(aCot(x)).toBe("2027-11-08 9:30");
    expect(estadoBolsa(cot(2027, 11, 8, 9, 29), CALENDARIO_2027).tipo).toBe("PREPARACION");
    expect(estadoBolsa(cot(2027, 11, 8, 9, 30), CALENDARIO_2027).tipo).toBe("ABIERTA");
  });
});

describe("días sin rueda", () => {
  it("sábado: cerrada por fin de semana y abre el lunes", () => {
    const x = estadoBolsa(cot(2027, 2, 13, 11, 0), CALENDARIO_2027);
    expect(x.tipo).toBe("CERRADA");
    if (x.tipo === "CERRADA") {
      expect(x.motivo).toBe("FIN_DE_SEMANA");
      expect(aCot(x)).toBe("2027-02-15 9:30");
    }
  });

  it("domingo: igual", () => {
    const x = estadoBolsa(cot(2027, 2, 14, 11, 0), CALENDARIO_2027);
    expect(x.tipo === "CERRADA" && x.motivo).toBe("FIN_DE_SEMANA");
  });

  it("festivo ficticio entre semana: cerrada por festivo y abre el día hábil siguiente", () => {
    const x = estadoBolsa(cot(2027, 3, 22, 11, 0), CALENDARIO_2027);
    expect(x.tipo).toBe("CERRADA");
    if (x.tipo === "CERRADA") {
      expect(x.motivo).toBe("FESTIVO");
      expect(aCot(x)).toBe("2027-03-23 8:30");
    }
  });

  it("el festivo cierra incluso el día anterior a la apertura: el viernes 19-mar a las 16:30 abre el martes 23", () => {
    const x = estadoBolsa(cot(2027, 3, 19, 16, 30), CALENDARIO_2027);
    expect(x.tipo === "CERRADA" && aCot(x)).toBe("2027-03-23 8:30");
  });

  it("un puente de dos días salta ambos: el miércoles 5-may a las 17:00 abre el lunes 10", () => {
    const x = estadoBolsa(cot(2027, 5, 5, 17, 0), CALENDARIO_2027);
    expect(x.tipo === "CERRADA" && aCot(x)).toBe("2027-05-10 8:30");
  });

  it("año sin sembrar (2028): se calcula igual y lo avisa con la bandera", () => {
    const x = estadoBolsa(cot(2028, 1, 4, 10, 0), CALENDARIO_2027);
    expect(x.tipo).toBe("ABIERTA");
    expect(x.calendarioSinAnio).toBe(true);
    expect(estadoBolsa(cot(2027, 2, 10, 10, 0), CALENDARIO_2027).calendarioSinAnio).toBe(false);
  });

  it("la lectura caída (respaldo) también levanta la bandera", () => {
    const x = estadoBolsa(cot(2027, 2, 10, 10, 0), { ...SIN_FESTIVOS_2027, respaldo: true });
    expect(x.calendarioSinAnio).toBe(true);
  });

  it("sin día hábil en 14 días, abre es null", () => {
    const todos = new Set(Array.from({ length: 40 }, (_, k) => new Date(Date.UTC(2027, 1, 11 + k)).toISOString().slice(0, 10)));
    const x = estadoBolsa(cot(2027, 2, 10, 17, 0), { noHabiles: todos, aniosCubiertos: new Set([2027]) });
    expect(x.tipo === "CERRADA" && x.abre).toBeNull();
  });
});

describe("24 y 31 de diciembre", () => {
  const e = (h: number, mi: number, cal = CALENDARIO_2027): EstadoBolsa => estadoBolsa(cot(2027, 12, 24, h, mi), cal);

  it("el 24-dic-2027: 9:14 cerrada, 9:15 abierta, 12:59 abierta, 13:00 cerrada, sin preparación ni subasta", () => {
    expect(e(9, 14).tipo).toBe("CERRADA");
    expect(e(9, 15).tipo).toBe("ABIERTA");
    const x = e(12, 59);
    expect(x.tipo === "ABIERTA" && x.minutosFaltan).toBe(1);
    expect(e(13, 0).tipo).toBe("CERRADA");
    expect(e(9, 0).tipo).not.toBe("PREPARACION");
  });

  it("el 24-dic cerrada abre el lunes 27 a las 9:30", () => {
    const x = e(13, 0);
    expect(x.tipo === "CERRADA" && aCot(x)).toBe("2027-12-27 9:30");
  });

  it("si el calendario marca el 24-dic como no hábil, está cerrada por festivo", () => {
    const x = e(10, 0, { noHabiles: new Set(["2027-12-24"]), aniosCubiertos: new Set([2027]) });
    expect(x.tipo === "CERRADA" && x.motivo).toBe("FESTIVO");
  });

  it("el 31-dic-2027 lleva horario normal y su bandera; otro día no la lleva", () => {
    const x = estadoBolsa(cot(2027, 12, 31, 10, 0), CALENDARIO_2027);
    expect(x.tipo).toBe("ABIERTA");
    expect(x.dia31Dic).toBe(true);
    expect(estadoBolsa(cot(2027, 12, 30, 10, 0), CALENDARIO_2027).dia31Dic).toBe(false);
  });
});

describe("la hora la da el argumento", () => {
  it("el mismo instante da el mismo estado, sin leer el reloj", () => {
    const a = estadoBolsa(cot(2027, 2, 10, 10, 0), CALENDARIO_2027);
    const b = estadoBolsa(cot(2027, 2, 10, 10, 0), CALENDARIO_2027);
    expect(a).toEqual(b);
  });
});
