import { describe, expect, test } from "vitest";
import { etiquetaDe, hastaLas, inicioDeHora, medianocheDe, momentoDe, tramosDeHoy } from "@/ahora/tiempo";
import { hora, ZONA } from "./apoyo";

const iso = (s: string) => new Date(s);

describe("etiquetas en la zona del cliente", () => {
  const ahora = hora("15:21");

  test.each([
    [hora("10:50"), "10:50"],
    [hora("0:05"), "0:05"],
    [hora("23:50", 14), "ayer, 23:50"],
    [hora("9:10", 12), "12 de enero, 9:10"],
    [hora("9:00", 16), "mañana, 9:00"],
    [iso("2027-02-01T00:00:00-05:00"), "1 de febrero"],
  ])("%s → %s", (en, esperada) => {
    expect(etiquetaDe(en, ahora, ZONA)).toBe(esperada);
  });

  test("pasada la medianoche, lo de hace diez minutos es «ayer»", () => {
    expect(etiquetaDe(hora("23:50", 14), hora("0:20"), ZONA)).toBe("ayer, 23:50");
  });

  test("el momento lleva el instante y la etiqueta", () => {
    expect(momentoDe(hora("10:50"), ahora, ZONA)).toEqual({ iso: "2027-01-15T15:50:00.000Z", etiqueta: "10:50" });
  });

  test.each([
    [hora("14:25"), "Hasta las 14:25"],
    [hora("1:05"), "Hasta la 1:05"],
    [hora("23:50", 14), "Hasta las 23:50 de ayer"],
    [hora("9:10", 12), "Hasta las 9:10 del 12 de enero"],
  ])("hasta cuándo se leyó: %s → %s", (en, esperada) => {
    expect(hastaLas(en, ahora, ZONA)).toBe(esperada);
  });
});

describe("el día del cliente", () => {
  test("la medianoche es la de su zona, no la de UTC", () => {
    expect(medianocheDe(iso("2027-01-16T03:00:00Z"), ZONA)).toEqual(iso("2027-01-15T05:00:00Z"));
    expect(medianocheDe(iso("2027-01-16T05:00:00Z"), ZONA)).toEqual(iso("2027-01-16T05:00:00Z"));
  });

  test("los tramos van de la medianoche a ahora, uno por hora de reloj", () => {
    const tramos = tramosDeHoy(hora("2:10"), ZONA);
    expect(tramos).toEqual([hora("0:00"), hora("1:00"), hora("2:00")]);
    expect(tramosDeHoy(hora("0:00"), ZONA)).toEqual([hora("0:00")]);
  });

  test("zona con desfase de media hora: el tramo empieza en punto del reloj local", () => {
    const tramos = tramosDeHoy(iso("2027-01-15T01:40:00+05:30"), "Asia/Kolkata");
    expect(tramos).toEqual([iso("2027-01-15T00:00:00+05:30"), iso("2027-01-15T01:00:00+05:30")]);
  });

  test("horario de verano que adelanta: ese día tiene 23 tramos", () => {
    const tramos = tramosDeHoy(iso("2027-03-28T23:30:00+02:00"), "Europe/Madrid");
    expect(tramos).toHaveLength(23);
    expect(tramos[0]).toEqual(iso("2027-03-28T00:00:00+01:00"));
    expect(tramos[2]).toEqual(iso("2027-03-28T03:00:00+02:00"));
  });

  test("horario de verano que atrasa: ese día tiene 25 tramos", () => {
    expect(tramosDeHoy(iso("2027-10-31T23:30:00+01:00"), "Europe/Madrid")).toHaveLength(25);
  });

  test("donde la medianoche no existe, el día empieza en el primer instante que sí", () => {
    // En La Habana el reloj salta de 0:00 a 1:00.
    const inicio = medianocheDe(iso("2027-03-14T12:00:00-04:00"), "America/Havana");
    expect(inicio).toEqual(iso("2027-03-14T01:00:00-04:00"));
  });
});

test("a la hora en punto, la hora que empieza ya tiene su tramo", () => {
  expect(tramosDeHoy(new Date("2027-01-15T10:00:00-05:00"), "America/Bogota")).toHaveLength(11);
});

test("el inicio de la hora es el del reloj del cliente, también donde la zona va corrida media hora", () => {
  expect(inicioDeHora(new Date("2027-01-15T14:10:09.123Z"), "America/Bogota")).toEqual(new Date("2027-01-15T14:00:00Z"));
  expect(inicioDeHora(new Date("2027-01-15T14:10:09.123Z"), "Asia/Kolkata")).toEqual(new Date("2027-01-15T13:30:00Z"));
});
