// El filtro de día compartido por las barras, el negocio de la meta, su guardado y el precio más fresco: el día de Colombia
// (UTC-5 fijo) de un instante, y si un instante es de hoy y ya pasó. Fechas de 2027.
import { describe, expect, it } from "vitest";
import { diaCot, esDeHoyCot } from "@/precios/intradia/dia-cot";

const cot = (texto: string): Date => new Date(`${texto.replace(" ", "T")}-05:00`);

describe("diaCot", () => {
  it("es la medianoche UTC de la fecha de Colombia, comparable entre instantes del mismo día", () => {
    expect(diaCot(cot("2027-02-09 00:00:00").getTime())).toBe(Date.UTC(2027, 1, 9));
    expect(diaCot(cot("2027-02-09 23:59:59").getTime())).toBe(Date.UTC(2027, 1, 9));
    expect(diaCot(cot("2027-02-10 00:00:00").getTime())).toBe(Date.UTC(2027, 1, 10));
  });

  it("las 04:30 UTC son las 23:30 de ayer en Colombia", () => {
    expect(diaCot(Date.UTC(2027, 1, 9, 4, 30))).toBe(Date.UTC(2027, 1, 8));
  });
});

describe("esDeHoyCot", () => {
  const ahora = cot("2027-02-09 11:50:00");

  it("un instante de hoy que ya pasó, sí; justo ahora, sí; el principio del día, sí", () => {
    expect(esDeHoyCot(cot("2027-02-09 11:47:23"), ahora)).toBe(true);
    expect(esDeHoyCot(ahora, ahora)).toBe(true);
    expect(esDeHoyCot(cot("2027-02-09 00:00:00"), ahora)).toBe(true);
  });

  it("el futuro, aunque sea de hoy, no; otro día, no", () => {
    expect(esDeHoyCot(cot("2027-02-09 11:50:01"), ahora)).toBe(false);
    expect(esDeHoyCot(cot("2027-02-08 15:59:00"), ahora)).toBe(false);
    expect(esDeHoyCot(cot("2027-02-10 00:00:00"), ahora)).toBe(false);
  });

  it("una fecha inválida no es de hoy", () => {
    expect(esDeHoyCot(new Date(Number.NaN), ahora)).toBe(false);
  });
});
