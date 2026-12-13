// Textos del reloj de la bolsa (rebanada 6): tablas fijas, sin Intl, sin consejo.
import { describe, expect, it } from "vitest";
import { estadoBolsa } from "@/bolsa/estado-bolsa";
import { claveAnuncio, dateTimeIso, textoEstado, textoFecha, textosReloj } from "@/bolsa/textos-reloj";
import { CALENDARIO_2026, CALENDARIO_2027, cot } from "./ayudas";

const estado = (a: Date, cal = CALENDARIO_2027): string => textoEstado(estadoBolsa(a, cal), a);

describe("textoFecha", () => {
  it("día, fecha y hora de Colombia en 24 h y sin segundos", () => {
    expect(textoFecha(cot(2026, 11, 27, 15, 42))).toBe("Viernes 27 de noviembre de 2026 · 15:42 COT");
    expect(textoFecha(cot(2026, 11, 27, 15, 42, 59))).toBe("Viernes 27 de noviembre de 2026 · 15:42 COT");
  });

  it("la hora lleva minutos de dos cifras y la medianoche es 0:00", () => {
    expect(textoFecha(cot(2027, 2, 10, 9, 5))).toBe("Miércoles 10 de febrero de 2027 · 9:05 COT");
    expect(textoFecha(cot(2027, 12, 31, 0, 0))).toBe("Viernes 31 de diciembre de 2027 · 0:00 COT");
  });

  it("usa la fecha de Colombia, no la de UTC (22:30 COT ya es el día siguiente en UTC)", () => {
    expect(textoFecha(new Date("2027-02-11T03:30:00Z"))).toBe("Miércoles 10 de febrero de 2027 · 22:30 COT");
  });

  it("los doce meses y los siete días salen con su nombre", () => {
    const meses = Array.from({ length: 12 }, (_, k) => textoFecha(cot(2027, k + 1, 1, 12, 0)).split(" ")[3]);
    expect(meses).toEqual(["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"]);
    const dias = Array.from({ length: 7 }, (_, k) => textoFecha(cot(2027, 2, 7 + k, 12, 0)).split(" ")[0]);
    expect(dias).toEqual(["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"]);
  });
});

describe("dateTimeIso", () => {
  it("lleva el desfase de Colombia", () => {
    expect(dateTimeIso(cot(2026, 11, 27, 15, 42, 59))).toBe("2026-11-27T15:42:00-05:00");
  });
});

describe("textoEstado", () => {
  it("abierta: cierre de la bolsa en N min", () => {
    expect(estado(cot(2027, 2, 10, 15, 42))).toBe("Cierre de la bolsa en 13 min");
    expect(estado(cot(2027, 2, 10, 15, 54))).toBe("Cierre de la bolsa en 1 min");
  });

  it("abierta con menos de un minuto: «menos de 1 min»", () => {
    expect(estado(cot(2027, 2, 10, 15, 54, 30))).toBe("Cierre de la bolsa en menos de 1 min");
  });

  it("abierta con una hora o más: horas y minutos", () => {
    expect(estado(cot(2027, 2, 10, 10, 0))).toBe("Cierre de la bolsa en 5 h 55 min");
    expect(estado(cot(2027, 2, 10, 14, 55))).toBe("Cierre de la bolsa en 1 h");
  });

  it("subasta: termina hacia las 16:00 (15:00 en el verano de EE. UU.)", () => {
    expect(estado(cot(2027, 2, 10, 15, 57))).toBe("Subasta de cierre · termina hacia las 16:00");
    expect(estado(cot(2027, 6, 10, 14, 57))).toBe("Subasta de cierre · termina hacia las 15:00");
  });

  it("preparación: abre a las 9:30", () => {
    expect(estado(cot(2027, 2, 10, 9, 20))).toBe("Preparación de apertura · abre a las 9:30");
  });

  it("cerrada el mismo día antes de la preparación: abre hoy", () => {
    expect(estado(cot(2027, 2, 10, 8, 0))).toBe("Bolsa cerrada · abre hoy a las 9:30");
  });

  it("cerrada después del cierre: abre mañana", () => {
    expect(estado(cot(2027, 2, 10, 16, 0))).toBe("Bolsa cerrada · abre mañana a las 9:30");
    expect(estado(cot(2027, 2, 14, 12, 0))).toBe("Bolsa cerrada · abre mañana a las 9:30");
  });

  it("viernes por la tarde: abre el lunes, con su número", () => {
    expect(estado(cot(2026, 11, 27, 16, 30), CALENDARIO_2026)).toBe("Bolsa cerrada · abre el lunes 30 a las 9:30");
  });

  it("si la apertura cae en otro mes, lleva el mes", () => {
    expect(estado(cot(2027, 2, 26, 17, 0))).toBe("Bolsa cerrada · abre el lunes 1 de marzo a las 9:30");
  });

  it("el lunes siguiente al cambio de hora abre a las 8:30", () => {
    expect(estado(cot(2027, 3, 12, 16, 30))).toBe("Bolsa cerrada · abre el lunes 15 a las 8:30");
  });

  it("festivo: «Bolsa cerrada (festivo)» y la próxima apertura", () => {
    expect(estado(cot(2027, 3, 22, 11, 0))).toBe("Bolsa cerrada (festivo) · abre mañana a las 8:30");
  });

  it("sin día hábil a la vista, solo «Bolsa cerrada»", () => {
    const todos = new Set(Array.from({ length: 40 }, (_, k) => new Date(Date.UTC(2027, 1, 11 + k)).toISOString().slice(0, 10)));
    const a = cot(2027, 2, 10, 17, 0);
    expect(textoEstado(estadoBolsa(a, { noHabiles: todos, aniosCubiertos: new Set([2027]) }), a)).toBe("Bolsa cerrada");
  });

  it("año sin festivos sembrados: agrega «(festivos por verificar)»", () => {
    expect(estado(cot(2028, 1, 4, 15, 42))).toBe("Cierre de la bolsa en 13 min (festivos por verificar)");
  });

  it("31 de diciembre: agrega «horario del día por verificar»", () => {
    expect(estado(cot(2027, 12, 31, 15, 42))).toBe("Cierre de la bolsa en 13 min · horario del día por verificar");
  });

  it("sincronía vencida: agrega «hora sin confirmar»", () => {
    const a = cot(2027, 2, 10, 15, 42);
    expect(textoEstado(estadoBolsa(a, CALENDARIO_2027), a, true)).toBe("Cierre de la bolsa en 13 min · hora sin confirmar");
  });
});

describe("textosReloj", () => {
  it("junta la fecha y el estado con « · » y trae el dateTime", () => {
    const a = cot(2027, 2, 10, 15, 42);
    const t = textosReloj(a, estadoBolsa(a, CALENDARIO_2027));
    expect(t.fecha).toBe("Miércoles 10 de febrero de 2027 · 15:42 COT");
    expect(t.estado).toBe("Cierre de la bolsa en 13 min");
    expect(t.completo).toBe("Miércoles 10 de febrero de 2027 · 15:42 COT · Cierre de la bolsa en 13 min");
    expect(t.dateTime).toBe("2027-02-10T15:42:00-05:00");
  });

  it("es idéntico en dos llamadas (servidor y navegador dan lo mismo)", () => {
    const a = cot(2027, 2, 10, 15, 42);
    expect(textosReloj(a, estadoBolsa(a, CALENDARIO_2027))).toEqual(textosReloj(a, estadoBolsa(a, CALENDARIO_2027)));
  });
});

describe("claveAnuncio (lo que mueve la región aria-live)", () => {
  const clave = (h: number, mi: number): string => claveAnuncio(estadoBolsa(cot(2027, 2, 10, h, mi), CALENDARIO_2027));

  it("dentro de un mismo tramo la clave no cambia y en cada umbral (30, 15, 5 y 1 min) cambia", () => {
    expect(clave(10, 0)).toBe(clave(15, 24));
    const cruces = [clave(15, 24), clave(15, 25), clave(15, 40), clave(15, 50), clave(15, 54)];
    expect(new Set(cruces).size).toBe(5);
    expect(clave(15, 39)).toBe(clave(15, 25));
    expect(clave(15, 49)).toBe(clave(15, 40));
    expect(clave(15, 51)).toBe(clave(15, 50));
    expect(clave(15, 53)).toBe(clave(15, 50));
  });

  it("cambia con el tipo de estado y no con los minutos de la cerrada", () => {
    expect(clave(9, 20)).not.toBe(clave(9, 30));
    expect(clave(15, 56)).not.toBe(clave(16, 0));
    expect(clave(16, 0)).toBe(clave(20, 0));
    expect(clave(15, 56)).toBe(clave(15, 58));
  });
});
