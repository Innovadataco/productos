// E2' · ronda 3 · `invariantesOk` (construir.ts): la segunda capa de `validarSenal`. Sin prueba propia, si devolviera siempre true todo pasaba. Un caso por invariante, con objetos
// incoherentes armados a mano, y controles con señales EMITIDAS de verdad. Datos FICTICIOS.
import { describe, expect, it } from "vitest";
import { invariantesOk, senalConUmbral, senalInformativa, senalSinDato, umbralDeFila } from "@/operar/senales/construir";
import { senalComision } from "@/operar/senales/comision";
import type { Senal } from "@/operar/senales/tipos";
import { D, tarifaTrii } from "./apoyo/tarifas.ficticio";
import { FILA_FICTICIA } from "./apoyo/umbrales.ficticio";

const comoSenal = (x: Record<string, unknown>): Senal => x as unknown as Senal;
const VALOR_COMISION = { total: "1", pct: "0.5", cantidadDesde: { tipo: "NUNCA_BAJA" } } as const;
const UMBRAL = umbralDeFila(FILA_FICTICIA, "comision");

const informativa = () => senalInformativa("tendencia", { tendencia: "SUBE", media50: "10", media200: "9", diferenciaPct: "11.1", volatilidadMensualPct: "2.5" });
const sinDato = () => senalSinDato("no-perder", "TARIFA");
const sinAviso = () => senalConUmbral("comision", VALOR_COMISION, UMBRAL, { numerador: D("0.5"), denominador: D("100") });
const conAviso = () => senalConUmbral("comision", { ...VALOR_COMISION, total: "20", pct: "20" }, UMBRAL, { numerador: D("20"), denominador: D("100") });

/** Una copia suelta (sin el registro de lo emitido) con los campos cambiados: `invariantesOk` solo mira la forma. */
const con = (s: Senal, cambios: Record<string, unknown>): Senal => comoSenal({ ...s, ...cambios });

describe("invariantesOk · CONTROLES: lo coherente da true", () => {
  it.each([
    ["informativa", informativa],
    ["sin dato", sinDato],
    ["sin aviso (con umbral)", sinAviso],
    ["aviso (con umbral)", conAviso],
  ])("la señal %s emitida de verdad", (_n, fabricar) => {
    expect(invariantesOk(fabricar())).toBe(true);
  });
  it("las que arma una señal pura de verdad (comisión con tarifa), con y sin fila", () => {
    const entrada = { lado: "COMPRA", cantidad: 98n, precio: D("15100"), tarifas: { COMPRA: tarifaTrii() } } as const;
    expect(invariantesOk(senalComision({ ...entrada, umbrales: FILA_FICTICIA }))).toBe(true);
    expect(invariantesOk(senalComision({ ...entrada, umbrales: null }))).toBe(true);
  });
});

describe("invariantesOk · color ↔ estado", () => {
  it.each([
    ["una INFORMATIVA con color ROJO", informativa(), { color: "ROJO" }],
    ["una SIN_DATO con color ROJO", sinDato(), { color: "ROJO" }],
    ["una SIN_AVISO con color ROJO", sinAviso(), { color: "ROJO" }],
    ["un AVISO con color NEUTRO", conAviso(), { color: "NEUTRO" }],
    ["un AVISO sin color", conAviso(), { color: undefined }],
  ])("%s da false", (_n, s, cambios) => {
    expect(invariantesOk(con(s, cambios))).toBe(false);
  });
});

describe("invariantesOk · SIN_DATO: valor null y motivo de SU señal", () => {
  it.each([
    ["con valor", { valor: { total: "1" } }],
    ["sin motivo (null)", { motivoSinDato: null }],
    ["con un motivo que no es de su señal (el de otra: HISTORIA_INSUFICIENTE no es de no-perder)", { motivoSinDato: "HISTORIA_INSUFICIENTE" }],
    ["con un motivo que no existe", { motivoSinDato: "INVENTADO" }],
  ])("una SIN_DATO %s da false", (_n, cambios) => {
    expect(invariantesOk(con(sinDato(), cambios))).toBe(false);
  });
});

describe("invariantesOk · INFORMATIVA, AVISO y SIN_AVISO: con valor y sin motivo", () => {
  it.each([
    ["INFORMATIVA", informativa],
    ["SIN_AVISO", sinAviso],
    ["AVISO", conAviso],
  ])("una %s sin valor (null) da false", (_n, fabricar) => {
    expect(invariantesOk(con(fabricar(), { valor: null }))).toBe(false);
  });
  it.each([
    ["INFORMATIVA", informativa],
    ["SIN_AVISO", sinAviso],
    ["AVISO", conAviso],
  ])("una %s con motivo de sin dato da false", (_n, fabricar) => {
    expect(invariantesOk(con(fabricar(), { motivoSinDato: "TARIFA" }))).toBe(false);
  });
});

describe("invariantesOk · umbral", () => {
  it("una INFORMATIVA con umbral da false", () => {
    expect(invariantesOk(con(informativa(), { umbral: UMBRAL.marca }))).toBe(false);
  });
  it.each([
    ["SIN_AVISO", sinAviso],
    ["AVISO", conAviso],
  ])("una %s sin umbral (null) da false", (_n, fabricar) => {
    expect(invariantesOk(con(fabricar(), { umbral: null }))).toBe(false);
  });
});

// E3' T3 · BAJO-3 del security: en las claves con umbral, `SIN_UMBRALES` <=> umbral null (la segunda capa, en ejecución; los tipos lo cierran aparte). Rojo primero.
describe("invariantesOk · SIN_DATO en las claves con umbral: motivo SIN_UMBRALES <=> umbral null", () => {
  const sinFila = (clave: "dividendo" | "comision" | "puntas") => senalSinDato(clave, "SIN_UMBRALES", null);
  const conFila = () => senalSinDato("comision", "TARIFA", UMBRAL.marca);
  it.each(["dividendo", "comision", "puntas"] as const)("CONTROL · %s sin fila (SIN_UMBRALES, umbral null) es coherente", (clave) => {
    expect(invariantesOk(sinFila(clave))).toBe(true);
  });
  it("CONTROL · con fila y un motivo propio (TARIFA, con su umbral) es coherente", () => {
    expect(invariantesOk(conFila())).toBe(true);
  });
  it("SIN_UMBRALES con un umbral presente se rechaza", () => {
    expect(invariantesOk(con(sinFila("comision"), { umbral: UMBRAL.marca }))).toBe(false);
  });
  it.each([
    ["dividendo", "SIN_DECRETO"],
    ["comision", "TARIFA"],
    ["puntas", "PUNTAS_NO_ESCRITAS"],
  ] as const)("%s con un motivo propio (%s) y umbral null se rechaza", (clave, motivo) => {
    expect(invariantesOk(con(sinFila(clave), { motivoSinDato: motivo }))).toBe(false);
  });
  it("en las claves sin umbral no aplica: SIN_DATO con umbral null y su motivo es coherente", () => {
    expect(invariantesOk(sinDato())).toBe(true);
  });
});
