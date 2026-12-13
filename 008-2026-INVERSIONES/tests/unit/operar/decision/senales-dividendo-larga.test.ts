// E2' · D3 (Fábrica, 12:48) · la línea de la señal 1 en «Ver detalle» toma la FORMA LARGA del boceto aprobado: fecha ex con sus días, pago, valor por acción, total «por sus N» (N = `valor.acciones`,
// del contrato v1.2 §4: la vista no lo recalcula) y qué pasa antes de la fecha ex. Fechas con `fecha()` del tablero («5-feb-2027», sin cero). Datos inventados (FICTICIA-*).
import { describe, expect, it } from "vitest";
import { aVistaSenales } from "@/app/operar/decision/vista-senales";
import { prohibidasEn } from "../informe/lenguaje";
import { conSenal, informativa, LISTA_COMPRA, LISTA_VENTA, senalesDueno } from "./apoyo/senales.ficticio";

const COP = (extra: Record<string, unknown> = {}) => informativa("dividendo", {
  fechaEx: "2026-12-15", dias: 8, fechaPago: "2026-12-29", valorPorAccion: "420", total: "50400", acciones: "120",
  antesDeLaEx: "LO_RECIBE_SI_COMPRA_ANTES", moneda: "COP", cobra: "CUMPLE", ...extra,
});
const USD = (extra: Record<string, unknown> = {}) => informativa("dividendo", {
  fechaEx: "2027-02-09", dias: 64, fechaPago: "2027-02-23", valorPorAccion: "0.08", total: "24", acciones: "300",
  antesDeLaEx: "LO_PIERDE_SI_VENDE_ANTES", moneda: "USD", ...extra,
});
const texto = (lista: readonly Record<string, unknown>[], d: Record<string, unknown>) => aVistaSenales(senalesDueno(conSenal(lista, d)))!.lineas.find((l) => l.clave === "dividendo")!.texto;

describe("señal 1 · forma larga del boceto", () => {
  it("compra, CUMPLE: «Dividendo: fecha ex 15-dic-2026, en 8 días; pago 29-dic-2026. $ 420 por acción, $ 50.400 por sus 120. Si compra antes de la fecha ex, lo recibe.»", () => {
    expect(texto(LISTA_COMPRA, COP())).toBe("Dividendo: fecha ex 15-dic-2026, en 8 días; pago 29-dic-2026. $ 420 por acción, $ 50.400 por sus 120. Si compra antes de la fecha ex, lo recibe.");
  });
  it("venta, NO_CUMPLE: dice que si vende antes de la fecha ex no lo recibe", () => {
    const t = texto(LISTA_VENTA, COP({ antesDeLaEx: "LO_PIERDE_SI_VENDE_ANTES", cobra: "NO_CUMPLE" }));
    expect(t).toBe("Dividendo: fecha ex 15-dic-2026, en 8 días; pago 29-dic-2026. $ 420 por acción, $ 50.400 por sus 120. Si vende antes de la fecha ex, no lo recibe.");
  });
  it("POR_VERIFICAR, en compra y en venta: al final, «Con una orden de hoy, está por verificar si lo recibe.»", () => {
    expect(texto(LISTA_COMPRA, COP({ cobra: "POR_VERIFICAR" }))).toBe("Dividendo: fecha ex 15-dic-2026, en 8 días; pago 29-dic-2026. $ 420 por acción, $ 50.400 por sus 120. Si compra antes de la fecha ex, lo recibe. Con una orden de hoy, está por verificar si lo recibe.");
    expect(texto(LISTA_VENTA, COP({ antesDeLaEx: "LO_PIERDE_SI_VENDE_ANTES", cobra: "POR_VERIFICAR" }))).toBe("Dividendo: fecha ex 15-dic-2026, en 8 días; pago 29-dic-2026. $ 420 por acción, $ 50.400 por sus 120. Si vende antes de la fecha ex, no lo recibe. Con una orden de hoy, está por verificar si lo recibe.");
  });
  it("dólares: «US$ 0,08 por acción, US$ 24,00 por sus 300, en dólares y sin convertir», sin signo de pesos y sin la frase de «por verificar»", () => {
    const t = texto(LISTA_VENTA, USD());
    expect(t).toBe("Dividendo: fecha ex 9-feb-2027, en 64 días; pago 23-feb-2027. US$ 0,08 por acción, US$ 24,00 por sus 300, en dólares y sin convertir. Si vende antes de la fecha ex, no lo recibe.");
    expect(t).not.toMatch(/(^|[^S])\$ \d|por verificar/); // ningún «$ » que no sea el de «US$ »
  });
  it("«en 1 día» en singular, y la fecha del pago sin cero a la izquierda («5-feb-2027»)", () => {
    const t = texto(LISTA_COMPRA, COP({ dias: 1, fechaEx: "2027-02-01", fechaPago: "2027-02-05" }));
    expect(t.startsWith("Dividendo: fecha ex 1-feb-2027, en 1 día; pago 5-feb-2027. ")).toBe(true);
  });
  it("N sale de `acciones`, con miles, y no se recalcula (el total y el valor por acción no coinciden a propósito)", () => {
    expect(texto(LISTA_COMPRA, COP({ acciones: "1237", total: "1" }))).toContain("$ 1 por sus 1.237. ");
  });
  it("control: la forma corta de los avisos («fecha ex en 8 días (…)») no sale", () => {
    expect(texto(LISTA_COMPRA, COP())).not.toMatch(/fecha ex en|\(/);
  });
  it("el lenguaje: ni «compre», «venda», «conviene» ni «vale la pena» en ninguna variante (con control positivo)", () => {
    const todas = [texto(LISTA_COMPRA, COP()), texto(LISTA_VENTA, COP({ antesDeLaEx: "LO_PIERDE_SI_VENDE_ANTES", cobra: "NO_CUMPLE" })), texto(LISTA_COMPRA, COP({ cobra: "POR_VERIFICAR" })), texto(LISTA_VENTA, USD())].join("\n");
    expect(todas.length).toBeGreaterThan(300);
    expect([...prohibidasEn(todas), ...(/vale\s+la\s+pena/i.test(todas) ? ["vale la pena"] : [])]).toEqual([]);
    expect(prohibidasEn(`${todas}\nHoy conviene vender`).length).toBeGreaterThan(0);
  });
});
