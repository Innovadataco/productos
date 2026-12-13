// Señal 1 · N-2 (type-design, vuelta 4 de F2a; NOTAS-E2 p10) · el total en USD se calcula con la precisión de las señales (40 cifras), no con la de 20 del Decimal de Prisma.
// Hoy `valor.mul(cantidad)` (dividendo.ts) redondea a 20 cifras significativas: con un producto de más de 20 cifras el total en USD sale redondeado, y el comentario dice «se calcula exacta».
// Rojo primero. Datos FICT: especie FICTD y cifras inventadas (un valor por acción y una cantidad de órdenes de magnitud absurdos, solo para pasar las 20 cifras).
import { describe, expect, it } from "vitest";
import { proximos, proximosEnUsd, type DecretoVigente } from "@/datos-oficiales/decretos/proximos";
import { senalDividendo, type EntradaDividendoSenal } from "@/operar/senales/dividendo";
import type { CalendarioBvc } from "@/precios/negociacion";
import { D } from "./apoyo/tarifas.ficticio";
import { FILA_FICTICIA } from "./apoyo/umbrales.ficticio";

const dia = (iso: string): Date => new Date(`${iso}T00:00:00Z`);
const HOY = dia("2026-12-07");
const CAL: CalendarioBvc = { noHabiles: new Set<string>(), aniosCubiertos: new Set([2026, 2027]) };

const enUsd = (valor: string): DecretoVigente => ({
  id: "usd-p-1", instrumentoId: "ins-d", nemotecnico: "FICTD", tipo: "ORDINARIO", cuota: 1, moneda: "USD", valorPorAccion: D(valor),
  fechaAnuncio: dia("2026-11-17"), fechaEx: dia("2026-12-15"), fechaPago: dia("2026-12-23"), referenciaOficial: "sfc:FICT-D1", version: 1, vigente: true, anulada: false,
});
const entrada = (valor: string, c: Partial<EntradaDividendoSenal> = {}): EntradaDividendoSenal => {
  const decretos = [enUsd(valor)];
  return { proximos: proximos(decretos, new Map(), HOY), proximosUsd: proximosEnUsd(decretos, new Map(), HOY), especie: "FICTD", lado: "COMPRA", cantidad: 100n, hoy: HOY, tenenciaActual: 0n, calendario: CAL, umbrales: FILA_FICTICIA, ...c };
};

// 1234567.123456 × 9876543210987 = 12193255541677106284.611072 EXACTO (26 cifras significativas; hecho con enteros: 1234567123456 × 9876543210987 = 12193255541677106284611072, 6 decimales; el valor por acción de un decreto trae a lo más 6 decimales).
const VALOR = "1234567.123456";
const CANTIDAD = 9876543210987n;
const TOTAL_EXACTO = "12193255541677106284.611072";
// Lo que da hoy: el producto redondeado a 20 cifras significativas.
const TOTAL_A_20_CIFRAS = "12193255541677106285";

describe("señal 1 · el total en USD con un producto de más de 20 cifras", () => {
  it("compra: el total es el producto EXACTO (26 cifras), no el redondeado a 20", () => {
    const s = senalDividendo(entrada(VALOR, { cantidad: CANTIDAD }));
    expect(s.estado).toBe("AVISO");
    expect(s.valor).toMatchObject({ moneda: "USD", valorPorAccion: VALOR, total: TOTAL_EXACTO });
    expect(s.valor).not.toMatchObject({ total: TOTAL_A_20_CIFRAS });
  });
  it("venta con tenencia mayor que la cantidad: el mismo producto exacto (× min(cantidad, tenencia))", () => {
    const s = senalDividendo(entrada(VALOR, { lado: "VENTA", cantidad: CANTIDAD, tenenciaActual: CANTIDAD + 5n }));
    expect(s.valor).toMatchObject({ moneda: "USD", total: TOTAL_EXACTO });
  });
  it("venta con tenencia menor: el producto exacto con la tenencia", () => {
    // 1234567123456 × 9876543210000 = 12193255540458588533760000 con 6 decimales: 12193255540458588533.76 (el redondeo a 20 cifras daría 12193255540458588534).
    const s = senalDividendo(entrada(VALOR, { lado: "VENTA", cantidad: CANTIDAD, tenenciaActual: 9876543210000n }));
    expect(s.valor).toMatchObject({ total: "12193255540458588533.76" });
  });
  it("CANDADO (verde desde el inicio): con un producto de hasta 20 cifras el total ya es exacto y no cambia", () => {
    expect(senalDividendo(entrada("0.25", { cantidad: 100n })).valor).toMatchObject({ moneda: "USD", total: "25" });
    expect(senalDividendo(entrada("1234567.123456", { cantidad: 100000n })).valor).toMatchObject({ total: "123456712345.6" });
  });
});
