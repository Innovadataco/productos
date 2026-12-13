// E2' · ronda 4 · D3 (contrato v1.2 §4) · la señal 1 suma `acciones`: las acciones sobre las que se cuenta `total` (las `efectivas` de dividendo.ts), un entero en texto, en pesos y en dólares.
// Invariante: total = valorPorAccion × acciones, exacto (40 cifras). Rojo primero. Datos FICTICIOS.
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { proximos, proximosEnUsd, type DecretoVigente } from "@/datos-oficiales/decretos/proximos";
import { senalDividendo, type EntradaDividendoSenal } from "@/operar/senales/dividendo";
import type { CalendarioBvc } from "@/precios/negociacion";
import { D } from "./apoyo/tarifas.ficticio";
import { FILA_FICTICIA } from "./apoyo/umbrales.ficticio";

const dia = (iso: string): Date => new Date(`${iso}T00:00:00Z`);
const HOY = dia("2026-12-07");
const CAL: CalendarioBvc = { noHabiles: new Set<string>(), aniosCubiertos: new Set([2026, 2027]) };
const Decimal40 = Prisma.Decimal.clone({ precision: 40 });

const decreto = (c: Partial<DecretoVigente> = {}): DecretoVigente => ({
  id: "dec-1", instrumentoId: "ins-a", nemotecnico: "FICTA", tipo: "ORDINARIO", cuota: 1, moneda: "COP", valorPorAccion: D("2.613719"),
  fechaAnuncio: dia("2026-11-17"), fechaEx: dia("2026-12-15"), fechaPago: dia("2026-12-23"), referenciaOficial: "sfc:FICT-1", version: 1, vigente: true, anulada: false, ...c,
});
const enUsd = (c: Partial<DecretoVigente> = {}): DecretoVigente => decreto({ id: "usd-1", moneda: "USD", valorPorAccion: D("0.25"), ...c });
const entrada = (decretos: DecretoVigente[], c: Partial<EntradaDividendoSenal> = {}): EntradaDividendoSenal => ({
  proximos: proximos(decretos, new Map(), HOY), proximosUsd: proximosEnUsd(decretos, new Map(), HOY), especie: "FICTA", lado: "COMPRA", cantidad: 100n, hoy: HOY, tenenciaActual: 500n, calendario: CAL, umbrales: FILA_FICTICIA, ...c,
});
const valorDe = (e: EntradaDividendoSenal) => senalDividendo(e).valor as unknown as { moneda: string; valorPorAccion: string; total: string; acciones: string };

const CASOS: readonly (readonly [string, () => EntradaDividendoSenal, string])[] = [
  ["COP en compra", () => entrada([decreto()]), "100"],
  ["COP en venta con tenencia MAYOR que la cantidad", () => entrada([decreto()], { lado: "VENTA", cantidad: 150n, tenenciaActual: 500n }), "150"],
  ["COP en venta con tenencia MENOR que la cantidad", () => entrada([decreto()], { lado: "VENTA", cantidad: 150n, tenenciaActual: 100n }), "100"],
  ["COP en venta con tenencia negativa (se recorta a 0)", () => entrada([decreto()], { lado: "VENTA", cantidad: 50n, tenenciaActual: -30n }), "0"],
  ["COP en venta sin tenencia (0)", () => entrada([decreto()], { lado: "VENTA", cantidad: 50n, tenenciaActual: 0n }), "0"],
  ["USD en compra", () => entrada([enUsd()]), "100"],
  ["USD en venta con tenencia MAYOR", () => entrada([enUsd()], { lado: "VENTA", cantidad: 150n, tenenciaActual: 500n }), "150"],
  ["USD en venta con tenencia MENOR", () => entrada([enUsd()], { lado: "VENTA", cantidad: 150n, tenenciaActual: 100n }), "100"],
  ["USD en venta con tenencia negativa (se recorta a 0)", () => entrada([enUsd()], { lado: "VENTA", cantidad: 50n, tenenciaActual: -30n }), "0"],
  ["USD con una cantidad de 13 cifras", () => entrada([enUsd({ valorPorAccion: D("1234567.123456") })], { cantidad: 9876543210987n }), "9876543210987"],
];

describe("señal 1 · `acciones`", () => {
  it.each(CASOS)("%s: `acciones` es el entero en texto de las acciones efectivas", (_n, fabricar, acciones) => {
    const v = valorDe(fabricar());
    expect(v.acciones).toBe(acciones);
    expect(v.acciones).toMatch(/^(0|[1-9][0-9]*)$/);
  });
  it.each(CASOS)("%s: total = valorPorAccion × acciones (exacto, 40 cifras)", (_n, fabricar) => {
    const v = valorDe(fabricar());
    expect(v.acciones, "acciones presente").toBeTypeOf("string");
    expect(new Decimal40(v.valorPorAccion).mul(new Decimal40(v.acciones)).toFixed()).toBe(v.total);
  });
  it("con fila de umbrales (AVISO o SIN_AVISO) también lo lleva, en pesos y en dólares", () => {
    for (const d of [decreto(), enUsd()]) expect(valorDe(entrada([d], { umbrales: FILA_FICTICIA })).acciones).toBe("100");
  });
});
