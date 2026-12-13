// El precio de Yahoo que prellena el simulador de /operar: el vigente del día (la última barra de hoy), su hora de Bogotá, el
// «dato viejo» con la misma regla de la alerta (umbral + holgura de Yahoo, solo en la rueda) y la regla de que lo que el dueño
// escribe manda. Datos inventados, 2027.
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { HOLGURA_ATRASO_YAHOO_MIN, RUEDA_COT } from "@/alertas/evaluar/frescura";
import { UMBRALES_OMISION } from "@/alertas/umbrales";
import { PRECIO_ACTUAL_MAX } from "@/operar/pantalla/entrada";
import { aYahooVista, precioYahooDelDia, rotuloYahoo, valorDelCampo } from "@/operar/pantalla/precio-yahoo";
import { prohibidasEn } from "../informe/lenguaje";

const barra = (iso: string, precio: string, secuencia = 0) => ({ id: `b-${iso}`, instante: new Date(iso), precio: new Prisma.Decimal(precio), secuencia });
// 12-mar-2027 (viernes): 10:42 COT = 15:42 UTC.
const BARRA_1042 = barra("2027-03-12T15:42:00Z", "2345.5");
const MIN = 60_000;
const EN_RUEDA = new Date("2027-03-12T15:50:00Z");

describe("precioYahooDelDia", () => {
  it("con barra de hoy: el precio de la última barra, con dos decimales y formato de la ficha, y su hora de Bogotá", () => {
    const r = precioYahooDelDia([barra("2027-03-12T15:30:00Z", "2300"), BARRA_1042], EN_RUEDA);
    expect(r).toEqual({ precio: "2.345,50", hora: "10:42", viejo: false, instante: "2027-03-12T15:42:00.000Z" });
  });

  it("la última por instante, aunque lleguen desordenadas", () => {
    expect(precioYahooDelDia([BARRA_1042, barra("2027-03-12T15:30:00Z", "2300")], EN_RUEDA)?.precio).toBe("2.345,50");
  });

  it("redondea a dos decimales (el pedido no acepta más) y no deja ceros de más en los miles", () => {
    expect(precioYahooDelDia([barra("2027-03-12T15:42:00Z", "11.714")], EN_RUEDA)?.precio).toBe("11,71");
    expect(precioYahooDelDia([barra("2027-03-12T15:42:00Z", "123456.005")], EN_RUEDA)?.precio).toBe("123.456,01");
    expect(precioYahooDelDia([barra("2027-03-12T15:42:00Z", "913")], EN_RUEDA)?.precio).toBe("913,00");
  });

  it("la hora es la de Bogotá: 00:05 COT es 05:05 UTC; 23:59 COT es 04:59 UTC del día siguiente", () => {
    const tarde = new Date("2027-03-13T04:59:30Z");
    expect(precioYahooDelDia([barra("2027-03-13T04:59:00Z", "10")], tarde)?.hora).toBe("23:59");
    expect(precioYahooDelDia([barra("2027-03-12T05:05:00Z", "10")], new Date("2027-03-12T05:10:00Z"))?.hora).toBe("00:05");
  });

  it("un precio que el pedido rechazaría (cero, negativo, redondeado a cero o por encima de un millón) es «sin precio»", () => {
    for (const malo of ["0", "-5", "0.004", PRECIO_ACTUAL_MAX.plus("0.01").toFixed(), PRECIO_ACTUAL_MAX.times(3).toFixed()]) expect(precioYahooDelDia([barra("2027-03-12T15:42:00Z", malo)], EN_RUEDA), malo).toBeNull();
    expect(precioYahooDelDia([barra("2027-03-12T15:42:00Z", PRECIO_ACTUAL_MAX.toFixed())], EN_RUEDA)?.precio).toBe("1.000.000,00");
    expect(precioYahooDelDia([barra("2027-03-12T15:42:00Z", "0.005")], EN_RUEDA)?.precio).toBe("0,01");
  });

  it("sin barras: null (el campo queda vacío)", () => {
    expect(precioYahooDelDia([], EN_RUEDA)).toBeNull();
  });

  it("una barra de otro día no cuenta como de hoy: null, nunca un precio viejo como si fuera de hoy", () => {
    expect(precioYahooDelDia([barra("2027-03-11T20:55:00Z", "2300")], EN_RUEDA)).toBeNull();
    // 12-mar 04:59 UTC todavía es 11-mar en Bogotá.
    expect(precioYahooDelDia([barra("2027-03-12T04:59:00Z", "2300")], EN_RUEDA)).toBeNull();
  });

  it("una barra posterior al reloj no cuenta", () => {
    expect(precioYahooDelDia([barra("2027-03-12T16:00:00Z", "2300")], EN_RUEDA)).toBeNull();
  });

  it("dato viejo: en la rueda, con más edad que el umbral de la alerta más la holgura de Yahoo", () => {
    const umbral = UMBRALES_OMISION.alertaDatoViejoMin + HOLGURA_ATRASO_YAHOO_MIN;
    const justo = new Date(BARRA_1042.instante.getTime() + umbral * MIN);
    const pasado = new Date(BARRA_1042.instante.getTime() + (umbral + 1) * MIN);
    expect(precioYahooDelDia([BARRA_1042], justo)?.viejo).toBe(false);
    expect(precioYahooDelDia([BARRA_1042], pasado)).toEqual({ precio: "2.345,50", hora: "10:42", viejo: true, instante: "2027-03-12T15:42:00.000Z" });
  });

  it("fuera de la rueda la última barra del día es la definitiva, no vieja", () => {
    expect(RUEDA_COT.cierra.hora).toBe(16);
    const cierre = barra("2027-03-12T20:55:00Z", "2350"); // 15:55 COT
    expect(precioYahooDelDia([cierre], new Date("2027-03-12T23:00:00Z"))?.viejo).toBe(false); // 18:00 COT
  });
});

describe("rotuloYahoo", () => {
  it("el rótulo fijo, con la hora de Bogotá", () => {
    expect(rotuloYahoo({ precio: "2.345,50", hora: "10:42", viejo: false, instante: "2027-03-12T15:42:00.000Z" })).toBe("Yahoo, 10:42; escriba el de trii si lo tiene");
  });

  it("si el dato es viejo, lo dice junto a la hora", () => {
    expect(rotuloYahoo({ precio: "2.345,50", hora: "10:42", viejo: true, instante: "2027-03-12T15:42:00.000Z" })).toBe("Yahoo, 10:42 (dato viejo); escriba el de trii si lo tiene");
  });

  it("no aconseja comprar ni vender", () => {
    for (const v of [false, true]) expect(prohibidasEn(rotuloYahoo({ precio: "1,00", hora: "09:31", viejo: v, instante: "2027-03-12T14:31:00.000Z" }))).toEqual([]);
  });
});

describe("valorDelCampo: lo que el dueño escribe manda", () => {
  const yahoo = { precio: "2.345,50", hora: "10:42", viejo: false, instante: "2027-03-12T15:42:00.000Z" };

  it("sin nada escrito (null) se prellena con Yahoo; sin Yahoo, vacío", () => {
    expect(valorDelCampo(null, yahoo)).toBe("2.345,50");
    expect(valorDelCampo(null, null)).toBe("");
    expect(valorDelCampo(null, undefined)).toBe("");
  });

  it("lo escrito nunca se pisa con Yahoo, ni con otro precio de Yahoo", () => {
    expect(valorDelCampo("2.400", yahoo)).toBe("2.400");
    expect(valorDelCampo("2.400", { ...yahoo, precio: "9,00" })).toBe("2.400");
    expect(valorDelCampo("2.400", null)).toBe("2.400");
  });

  it("si el dueño borra el campo (texto vacío escrito), queda vacío: no se vuelve a prellenar", () => {
    expect(valorDelCampo("", yahoo)).toBe("");
  });
});

describe("D-038 R3 · el instante de la barra (puntero que el cliente manda como instanteYahoo)", () => {
  it("es el de la última barra del día, en ISO UTC con segundos y milisegundos en cero", () => {
    const r = precioYahooDelDia([barra("2027-03-12T15:30:00Z", "2300"), BARRA_1042], EN_RUEDA);
    expect(r?.instante).toBe("2027-03-12T15:42:00.000Z");
    expect(r?.instante).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\.000Z$/);
  });

  it("el redondeo del precio no cambia y el instante sigue siendo el de la barra", () => {
    expect(precioYahooDelDia([barra("2027-03-12T15:42:00Z", "11.714")], EN_RUEDA)).toMatchObject({ precio: "11,71", instante: "2027-03-12T15:42:00.000Z" });
  });

  it("YahooVista lo lleva a la pantalla", () => {
    const p = precioYahooDelDia([BARRA_1042], EN_RUEDA);
    expect(p && aYahooVista(p).instante).toBe("2027-03-12T15:42:00.000Z");
  });
});
