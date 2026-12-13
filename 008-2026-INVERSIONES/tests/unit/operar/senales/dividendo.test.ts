// Señal 1 · dividendo vigente (D-039 §1, entrega E2'). Rojo primero. Datos FICTICIOS (especies FICT*), fechas fijas e inyectadas: nunca el reloj.
// Hoy es lunes 2026-12-07: el boceto dice «en 8 días» hasta el 2026-12-15 y «en 46 días» hasta el 2027-01-22.
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { proximos, proximosEnUsd, type DecretoVigente } from "@/datos-oficiales/decretos/proximos";
import { senalDividendo, type EntradaDividendoSenal } from "@/operar/senales/dividendo";
import type { CalendarioBvc } from "@/precios/negociacion";
import { D } from "./apoyo/tarifas.ficticio";
import { filaDe, FILA_FICTICIA } from "./apoyo/umbrales.ficticio";

const dia = (iso: string): Date => new Date(`${iso}T00:00:00Z`);
const HOY = dia("2026-12-07");
const CAL: CalendarioBvc = { noHabiles: new Set<string>(), aniosCubiertos: new Set([2026, 2027]) };
const enDias = (n: number): string => new Date(HOY.getTime() + n * 86_400_000).toISOString().slice(0, 10);

const decreto = (c: Partial<DecretoVigente> = {}): DecretoVigente => ({
  id: "dec-1", instrumentoId: "ins-a", nemotecnico: "FICTA", tipo: "ORDINARIO", cuota: 1, moneda: "COP", valorPorAccion: D("2.613719"),
  fechaAnuncio: dia("2026-11-17"), fechaEx: dia("2026-12-15"), fechaPago: dia("2026-12-23"), referenciaOficial: "sfc:FICT-1", version: 1,
  vigente: true, anulada: false, ...c,
});
const enUsd = (c: Partial<DecretoVigente> = {}): DecretoVigente => decreto({ id: "usd-1", moneda: "USD", valorPorAccion: D("0.25"), ...c });

const entrada = (decretos: DecretoVigente[], c: Partial<EntradaDividendoSenal> = {}): EntradaDividendoSenal => ({
  proximos: proximos(decretos, new Map(), HOY), proximosUsd: proximosEnUsd(decretos, new Map(), HOY), especie: "FICTA", lado: "COMPRA", cantidad: 100n,
  hoy: HOY, tenenciaActual: 500n, calendario: CAL, umbrales: FILA_FICTICIA, ...c,
});
const exEn = (n: number) => decreto({ fechaEx: dia(enDias(n)), fechaPago: dia(enDias(n + 8)) });

describe("señal 1 · con fila de umbrales (15 días)", () => {
  it("la cuenta del boceto: del 07-dic al 15-dic son 8 días, con la fecha ex y el monto por acción en pesos", () => {
    const s = senalDividendo(entrada([decreto()]));
    expect(s).toEqual({
      clave: "dividendo", estado: "AVISO", color: "ROJO", motivoSinDato: null, umbral: { clave: "dividendo", valor: "15", unidad: "dias" },
      valor: { fechaEx: "2026-12-15", dias: 8, fechaPago: "2026-12-23", valorPorAccion: "2.613719", total: "261.3719", acciones: "100", moneda: "COP", cobra: "CUMPLE", antesDeLaEx: "LO_RECIBE_SI_COMPRA_ANTES" },
    });
  });
  it("15 días avisa y 16 no (≤ el umbral)", () => {
    expect(senalDividendo(entrada([exEn(15)]))).toMatchObject({ estado: "AVISO", color: "ROJO", valor: { dias: 15 } });
    expect(senalDividendo(entrada([exEn(16)]))).toMatchObject({ estado: "SIN_AVISO", color: "NEUTRO", umbral: { clave: "dividendo", valor: "15", unidad: "dias" }, valor: { dias: 16 } });
  });
  it("la otra cuenta del boceto: hasta el 22-ene son 46 días y no avisa", () => {
    expect(senalDividendo(entrada([decreto({ fechaEx: dia("2027-01-22"), fechaPago: dia("2027-01-29") })]))).toMatchObject({ estado: "SIN_AVISO", valor: { fechaEx: "2027-01-22", dias: 46 } });
  });
  it("fecha ex hoy: 0 días y avisa", () => {
    expect(senalDividendo(entrada([exEn(0)]))).toMatchObject({ estado: "AVISO", valor: { fechaEx: "2026-12-07", dias: 0 } });
  });
  it("umbral no entero: 14,5 contra 15 días no avisa y contra 14 días sí", async () => {
    const fila = await filaDe({ dividendoDiasAviso: 14.5 });
    expect(senalDividendo(entrada([exEn(15)], { umbrales: fila })).estado).toBe("SIN_AVISO");
    expect(senalDividendo(entrada([exEn(14)], { umbrales: fila })).estado).toBe("AVISO");
  });
  it("con el umbral en 0: avisa solo con la ex hoy", async () => {
    const fila = await filaDe({ dividendoDiasAviso: 0 });
    expect(senalDividendo(entrada([exEn(0)], { umbrales: fila })).estado).toBe("AVISO");
    expect(senalDividendo(entrada([exEn(1)], { umbrales: fila })).estado).toBe("SIN_AVISO");
  });
  it("una especie ficticia con la ex en 7 días: 7 días, avisa, y las otras especies no cuentan", () => {
    const otra = decreto({ id: "dec-b", instrumentoId: "ins-b", nemotecnico: "FICTB", fechaEx: dia(enDias(7)), fechaPago: dia(enDias(15)), valorPorAccion: D("10") });
    const s = senalDividendo(entrada([decreto({ fechaEx: dia(enDias(3)) }), otra], { especie: "FICTB" }));
    expect(s).toMatchObject({ estado: "AVISO", valor: { dias: 7, valorPorAccion: "10", fechaEx: enDias(7) } });
  });
  it("de varios decretos toma el más próximo y los de la misma ex se suman", () => {
    const a = decreto({ id: "a", valorPorAccion: D("1") });
    const b = decreto({ id: "b", tipo: "EXTRAORDINARIO", cuota: 2, valorPorAccion: D("0.5") });
    const lejano = decreto({ id: "c", fechaEx: dia("2027-03-01"), fechaPago: dia("2027-03-09"), valorPorAccion: D("99") });
    expect(senalDividendo(entrada([lejano, b, a])).valor).toMatchObject({ fechaEx: "2026-12-15", valorPorAccion: "1.5" });
  });
  it("sin decreto en la ventana (la ex ya pasó): SIN_DATO SIN_DECRETO con su umbral a la vista", () => {
    const s = senalDividendo(entrada([decreto({ fechaEx: dia("2026-12-01"), fechaPago: dia("2026-12-20") })]));
    expect(s).toEqual({ clave: "dividendo", estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: { clave: "dividendo", valor: "15", unidad: "dias" }, motivoSinDato: "SIN_DECRETO" });
  });
  it("sin ningún decreto de la especie: SIN_DATO SIN_DECRETO", () => {
    expect(senalDividendo(entrada([]))).toMatchObject({ estado: "SIN_DATO", valor: null, motivoSinDato: "SIN_DECRETO" });
    expect(senalDividendo(entrada([decreto()], { especie: "FICTZ" }))).toMatchObject({ estado: "SIN_DATO", motivoSinDato: "SIN_DECRETO" });
  });
});

describe("señal 1 · fecha de pago y total para la cantidad", () => {
  it("COP: la fecha de pago es la más tardía de los decretos en efectivo de la ex y el total es valor × cantidad", () => {
    const a = decreto({ id: "a", valorPorAccion: D("1"), fechaPago: dia("2026-12-20") });
    const b = decreto({ id: "b", tipo: "EXTRAORDINARIO", cuota: 2, valorPorAccion: D("0.5"), fechaPago: dia("2027-01-05") });
    expect(senalDividendo(entrada([a, b])).valor).toMatchObject({ moneda: "COP", fechaPago: "2027-01-05", valorPorAccion: "1.5", total: "150" });
  });
  it("COP en venta: el total es sobre min(cantidad, tenencia)", () => {
    expect(senalDividendo(entrada([decreto({ valorPorAccion: D("2") })], { lado: "VENTA", cantidad: 150n, tenenciaActual: 100n })).valor).toMatchObject({ total: "200" });
  });
  it("USD: fecha de pago y total = valor × cantidad (compra) o × min(cantidad, tenencia) (venta)", () => {
    expect(senalDividendo(entrada([enUsd({ fechaPago: dia("2026-12-30") })])).valor).toMatchObject({ moneda: "USD", fechaPago: "2026-12-30", valorPorAccion: "0.25", total: "25" });
    expect(senalDividendo(entrada([enUsd()], { lado: "VENTA", cantidad: 150n, tenenciaActual: 100n })).valor).toMatchObject({ total: "25" });
    expect(senalDividendo(entrada([enUsd()], { lado: "VENTA", cantidad: 50n, tenenciaActual: 0n })).valor).toMatchObject({ total: "0" });
  });
  it("el valor en USD no trae cobra, y en pesos sí (por forma, no por null)", () => {
    expect("cobra" in senalDividendo(entrada([enUsd()])).valor!).toBe(false);
    expect("cobra" in senalDividendo(entrada([decreto()])).valor!).toBe(true);
  });
});

describe("señal 1 · la próxima ex sin dividendo en efectivo", () => {
  const escision = (c: Partial<DecretoVigente> = {}) => decreto({ id: "esc", tipo: "FRACCION_ESCISION", valorPorAccion: D("0.37"), ...c });
  it("solo FRACCION_ESCISION: SIN_DATO PROXIMA_EX_SIN_EFECTIVO, nunca «0 por acción» ni AVISO", () => {
    expect(senalDividendo(entrada([escision()]))).toEqual({
      clave: "dividendo", estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: expect.objectContaining({ clave: "dividendo", valor: "15", unidad: "dias" }), motivoSinDato: "PROXIMA_EX_SIN_EFECTIVO",
    });
  });
  it("sin fila: SIN_UMBRALES gana sobre PROXIMA_EX_SIN_EFECTIVO, sin umbral", () => {
    expect(senalDividendo(entrada([escision()], { umbrales: null }))).toMatchObject({ estado: "SIN_DATO", umbral: null, motivoSinDato: "SIN_UMBRALES" });
  });
  it("escisión a +5 días y efectivo a +20: SIN_DATO PROXIMA_EX_SIN_EFECTIVO (mira solo la próxima ex; buscar la siguiente es decisión de producto)", () => {
    const luego = decreto({ id: "efe", fechaEx: dia(enDias(20)), fechaPago: dia(enDias(28)) });
    expect(senalDividendo(entrada([escision({ fechaEx: dia(enDias(5)), fechaPago: dia(enDias(12)) }), luego]))).toMatchObject({ estado: "SIN_DATO", valor: null, motivoSinDato: "PROXIMA_EX_SIN_EFECTIVO" });
  });
  it("con una escisión y un dividendo en efectivo en la misma ex: sale el dividendo", () => {
    expect(senalDividendo(entrada([escision(), decreto()])).valor).toMatchObject({ valorPorAccion: "2.613719" });
  });
});

describe("señal 1 · USD sin convertir", () => {
  it("un decreto en USD (SOLO_USD): el monto en USD, 8 días, sin cuenta de cobro, nunca SIN_DATO", () => {
    const s = senalDividendo(entrada([enUsd()]));
    expect(s).toEqual({
      clave: "dividendo", estado: "AVISO", color: "ROJO", motivoSinDato: null, umbral: { clave: "dividendo", valor: "15", unidad: "dias" },
      valor: { fechaEx: "2026-12-15", dias: 8, fechaPago: "2026-12-23", valorPorAccion: "0.25", total: "25", acciones: "100", moneda: "USD", antesDeLaEx: "LO_RECIBE_SI_COMPRA_ANTES" },
    });
  });
  it("USD lejano: SIN_AVISO con su monto; en USD de la misma ex se suman", () => {
    const lejano = senalDividendo(entrada([enUsd({ fechaEx: dia(enDias(40)), fechaPago: dia(enDias(48)) })]));
    expect(lejano).toMatchObject({ estado: "SIN_AVISO", valor: { moneda: "USD", dias: 40 } });
    const dos = senalDividendo(entrada([enUsd(), enUsd({ id: "usd-2", cuota: 2, valorPorAccion: D("0.125") })]));
    expect(dos.valor).toMatchObject({ moneda: "USD", valorPorAccion: "0.375" });
  });
  it("dos decretos USD de ex distinta: el valor y la fecha de pago salen solo del primero", () => {
    const cerca = enUsd({ id: "u1", valorPorAccion: D("0.25"), fechaEx: dia(enDias(10)), fechaPago: dia(enDias(18)) });
    const lejos = enUsd({ id: "u2", valorPorAccion: D("9"), fechaEx: dia(enDias(40)), fechaPago: dia(enDias(48)) });
    expect(senalDividendo(entrada([lejos, cerca])).valor).toMatchObject({ fechaEx: enDias(10), dias: 10, valorPorAccion: "0.25", fechaPago: enDias(18), total: "25" });
  });
  it("tenencia negativa en una venta: el total en USD es 0, no negativo (se recorta a 0 como efectoDelDividendo)", () => {
    expect(senalDividendo(entrada([enUsd()], { lado: "VENTA", cantidad: 50n, tenenciaActual: -30n })).valor).toMatchObject({ moneda: "USD", total: "0" });
    expect(senalDividendo(entrada([decreto()], { lado: "VENTA", cantidad: 50n, tenenciaActual: -30n })).valor).toMatchObject({ moneda: "COP", total: "0" });
  });
  // Los decretos ya leídos no pueden traer NaN (el armado de `proximos` lo rechaza), así que se corrige el valor DESPUÉS de armarlos.
  const conValor = (moneda: "COP" | "USD", valor: string): EntradaDividendoSenal => {
    const e = entrada([decreto(), enUsd()], moneda === "USD" ? { proximos: [] } : { proximosUsd: [] });
    return {
      ...e,
      proximos: e.proximos.map((p) => ({ ...p, valorPorAccion: D(valor) })),
      proximosUsd: e.proximosUsd!.map((p) => ({ ...p, valorPorAccionUsd: D(valor) })),
    };
  };
  const MENSAJE_VALOR = new RangeError("Dividendo: el valor por acción debe ser un número finito mayor que cero.");
  it.each(["-2", "0", "NaN", "Infinity"])("un valor por acción en USD de %s lanza RangeError con texto fijo", (malo) => {
    expect(() => senalDividendo(conValor("USD", malo))).toThrow(RangeError);
    expect(() => senalDividendo(conValor("USD", malo))).toThrow(MENSAJE_VALOR);
  });
  it.each(["-2", "0", "NaN", "Infinity"])("un valor por acción en pesos de %s lanza lo mismo", (malo) => {
    expect(() => senalDividendo(conValor("COP", malo))).toThrow(RangeError);
    expect(() => senalDividendo(conValor("COP", malo))).toThrow(MENSAJE_VALOR);
  });
  it("COP y USD a la vez: gana COP aunque la ex en USD sea más cercana (lo decide efectoDelDividendo: SOLO_USD solo si no hay pesos)", () => {
    // Por el modelo de datos una especie tiene una sola moneda; si llegaran las dos, esta señal muestra la de pesos. La prueba fija esa conducta.
    const usdCerca = enUsd({ fechaEx: dia(enDias(3)), fechaPago: dia(enDias(11)) });
    const copLejos = decreto({ fechaEx: dia(enDias(10)), fechaPago: dia(enDias(18)) });
    expect(senalDividendo(entrada([usdCerca, copLejos])).valor).toMatchObject({ moneda: "COP", fechaEx: enDias(10), dias: 10 });
  });
  it("con decretos en pesos y en USD, la señal muestra el de pesos (el que calcula efectoDelDividendo)", () => {
    expect(senalDividendo(entrada([decreto(), enUsd()])).valor).toMatchObject({ moneda: "COP", valorPorAccion: "2.613719" });
  });
});

describe("señal 1 · en una venta", () => {
  it("avisa que si vende antes de la ex no lo recibe, con la cuenta de cobro de la venta", () => {
    const s = senalDividendo(entrada([decreto()], { lado: "VENTA", cantidad: 50n, tenenciaActual: 100n }));
    expect(s).toMatchObject({ estado: "AVISO", valor: { dias: 8, antesDeLaEx: "LO_PIERDE_SI_VENDE_ANTES", cobra: "NO_CUMPLE", total: "130.68595" } });
  });
  it("también en USD y en pesos", () => {
    expect(senalDividendo(entrada([enUsd()], { lado: "VENTA" })).valor).toMatchObject({ moneda: "USD", antesDeLaEx: "LO_PIERDE_SI_VENDE_ANTES" });
    expect(senalDividendo(entrada([decreto()], { lado: "VENTA" })).valor).toMatchObject({ antesDeLaEx: "LO_PIERDE_SI_VENDE_ANTES" });
  });
  it("en la compra nunca", () => {
    expect(senalDividendo(entrada([decreto()])).valor).toMatchObject({ antesDeLaEx: "LO_RECIBE_SI_COMPRA_ANTES" });
  });
});

describe("señal 1 · sin fila de umbrales: SIN_DATO «SIN_UMBRALES», sin color ni umbral", () => {
  it("con 8 días (que con fila avisarían): sin valor, neutro y sin umbral", () => {
    const s = senalDividendo(entrada([decreto()], { umbrales: null }));
    expect(s).toEqual({ clave: "dividendo", estado: "SIN_DATO", color: "NEUTRO", umbral: null, motivoSinDato: "SIN_UMBRALES", valor: null });
  });
  it("sin fila y sin decreto: SIN_UMBRALES gana sobre SIN_DECRETO, sin umbral", () => {
    expect(senalDividendo(entrada([], { umbrales: null }))).toMatchObject({ estado: "SIN_DATO", umbral: null, motivoSinDato: "SIN_UMBRALES" });
  });
});

describe("señal 1 · entradas inválidas (RangeError, como exigirOrden)", () => {
  it("cantidad 0 o negativa: RangeError (RECHAZADA CANTIDAD_INVALIDA de efectoDelDividendo)", () => {
    expect(() => senalDividendo(entrada([decreto()], { cantidad: 0n }))).toThrow(RangeError);
    expect(() => senalDividendo(entrada([decreto()], { cantidad: -5n }))).toThrow(/CANTIDAD_INVALIDA/);
  });
  it("una cantidad de 21 cifras lanza RangeError con texto fijo (mismo tope de magnitud de exigirOrden); 20 cifras entra", () => {
    const mensaje = new RangeError("Señal: la cantidad pasa la magnitud que se calcula exacta.");
    expect(() => senalDividendo(entrada([decreto()], { cantidad: 10n ** 20n }))).toThrow(RangeError);
    expect(() => senalDividendo(entrada([decreto()], { cantidad: 10n ** 20n }))).toThrow(mensaje);
    expect(senalDividendo(entrada([decreto()], { cantidad: 10n ** 20n - 1n })).estado).toBe("AVISO");
  });
  it("hoy que no es fecha de negocio (con hora): RangeError (FECHA_INVALIDA)", () => {
    expect(() => senalDividendo(entrada([decreto()], { hoy: new Date("2026-12-07T10:30:00Z") }))).toThrow(/FECHA_INVALIDA/);
  });
  it("un umbral de la fila mal formado nombra el campo", async () => {
    const fila = await filaDe({ dividendoDiasAviso: Number.NaN });
    expect(() => senalDividendo(entrada([decreto()], { umbrales: fila }))).toThrow(/dividendoDiasAviso/);
  });
  it("el mensaje es exacto y no lleva montos ni especie", () => {
    expect(() => senalDividendo(entrada([decreto()], { cantidad: 0n }))).toThrow(RangeError);
    expect(() => senalDividendo(entrada([decreto()], { cantidad: 0n }))).toThrow(new RangeError("Dividendo: la orden se rechazó (CANTIDAD_INVALIDA)."));
    expect(() => senalDividendo(entrada([decreto()], { hoy: new Date("2026-12-07T10:30:00Z") }))).toThrow(new RangeError("Dividendo: la orden se rechazó (FECHA_INVALIDA)."));
  });
});

describe("señal 1 · el valor no trae texto de pantalla ni de recomendación", () => {
  it("ninguna cadena del valor es una frase", () => {
    const s = senalDividendo(entrada([decreto()], { lado: "VENTA" }));
    expect(JSON.stringify(s)).not.toMatch(/compre|venda|conviene|vale la pena|no lo recibe/i);
    expect(new Prisma.Decimal(s.valor!.valorPorAccion).isFinite()).toBe(true);
  });
});
