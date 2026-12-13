// El precio más fresco de una especie en el día: la barra de 1 minuto o el último negocio de la meta de Yahoo. Módulo puro.
// Datos inventados (2027, precios como 1.000 y 990).
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { masFresco, type PuntoIntradia } from "@/precios/intradia/mas-fresco";

const cot = (texto: string): Date => new Date(`${texto.replace(" ", "T")}-05:00`);
const HOY = new Date("2027-02-09T00:00:00Z"); // el día de Colombia, a medianoche UTC
const AHORA = cot("2027-02-09 12:00:00");

const punto = (hhmmss: string, precio: string, fuente: string, dia = "2027-02-09", traido = "2027-02-09 11:59:00"): PuntoIntradia => ({
  instante: cot(`${dia} ${hhmmss}`), precio: new Prisma.Decimal(precio), fuente, conRetraso: true, traidoEn: cot(traido),
});
const barra = (hhmmss: string, precio = "1000", dia = "2027-02-09") => punto(hhmmss, precio, "yahoo", dia);
const negocio = (hhmmss: string, precio = "990", dia = "2027-02-09") => punto(hhmmss, precio, "yahoo:negocio", dia);

describe("masFresco", () => {
  it("gana el de instante mayor: el negocio más nuevo que la barra", () => {
    const r = masFresco(barra("10:30:00"), negocio("10:41:23"), HOY, AHORA);
    expect(r?.fuente).toBe("yahoo:negocio");
    expect(r?.precio.toString()).toBe("990");
    expect(r?.instante).toEqual(cot("2027-02-09 10:41:23"));
  });

  it("gana la barra cuando es más nueva que el negocio", () => {
    const r = masFresco(barra("10:45:00"), negocio("10:41:23"), HOY, AHORA);
    expect(r?.fuente).toBe("yahoo");
    expect(r?.precio.toString()).toBe("1000");
  });

  it("en un empate gana la barra", () => {
    const r = masFresco(barra("10:30:00", "1000"), negocio("10:30:00", "990"), HOY, AHORA);
    expect(r?.fuente).toBe("yahoo");
    expect(r?.precio.toString()).toBe("1000");
  });

  it("devuelve el traidoEn y el retraso del elegido, no los del otro", () => {
    const b = { ...barra("10:30:00"), traidoEn: cot("2027-02-09 10:52:00") };
    const n = { ...negocio("10:41:23"), traidoEn: cot("2027-02-09 11:02:00") };
    expect(masFresco(b, n, HOY, AHORA)?.traidoEn).toEqual(cot("2027-02-09 11:02:00"));
    expect(masFresco(b, null, HOY, AHORA)?.traidoEn).toEqual(cot("2027-02-09 10:52:00"));
  });

  it("sin barra, el negocio de hoy sirve (FICTICIA sin barras)", () => {
    expect(masFresco(null, negocio("10:41:23"), HOY, AHORA)?.fuente).toBe("yahoo:negocio");
  });

  it("sin negocio, la barra de siempre", () => {
    expect(masFresco(barra("10:30:00"), null, HOY, AHORA)?.fuente).toBe("yahoo");
  });

  it("sin ninguno: null", () => {
    expect(masFresco(null, null, HOY, AHORA)).toBeNull();
  });

  it("descarta lo de otro día: un negocio de ayer no le gana a la barra de hoy, ni sirve solo", () => {
    expect(masFresco(barra("09:45:00"), negocio("15:59:00", "990", "2027-02-08"), HOY, AHORA)?.fuente).toBe("yahoo");
    expect(masFresco(null, negocio("15:59:00", "990", "2027-02-08"), HOY, AHORA)).toBeNull();
    expect(masFresco(barra("15:59:00", "1000", "2027-02-08"), null, HOY, AHORA)).toBeNull();
  });

  it("descarta lo del futuro: un negocio posterior a ahora no gana", () => {
    expect(masFresco(barra("10:30:00"), negocio("12:00:01"), HOY, AHORA)?.fuente).toBe("yahoo");
    expect(masFresco(null, negocio("12:00:01"), HOY, AHORA)).toBeNull();
    expect(masFresco(barra("12:30:00"), null, HOY, AHORA)).toBeNull();
  });

  it("lo que cae exactamente en ahora todavía cuenta", () => {
    expect(masFresco(null, negocio("12:00:00"), HOY, AHORA)?.fuente).toBe("yahoo:negocio");
  });

  it("el borde del día de Colombia: las 23:59:59 de hoy en Colombia son de hoy y las 00:00:00 de mañana no", () => {
    const tarde = cot("2027-02-09 23:59:59");
    expect(masFresco(null, negocio("23:59:59"), HOY, tarde)?.fuente).toBe("yahoo:negocio");
    expect(masFresco(null, negocio("00:00:00", "990", "2027-02-10"), HOY, cot("2027-02-10 00:00:30"))).toBeNull();
  });

  it("no modifica lo que recibe", () => {
    const b = barra("10:30:00");
    const n = negocio("10:41:23");
    const antes = JSON.stringify([b, n]);
    masFresco(b, n, HOY, AHORA);
    expect(JSON.stringify([b, n])).toBe(antes);
  });
});
