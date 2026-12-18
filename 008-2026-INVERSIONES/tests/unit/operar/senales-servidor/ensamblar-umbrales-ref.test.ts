// E3' T5b · el ensamblador devuelve las señales y, aparte, la fila de umbrales MARCADA con la que las calculó (la que `versiones.umbrales` cita). Sin fila: null. ROJO primero.
import { beforeEach, describe, expect, it, vi } from "vitest";

const proximosPorMonedaDeEspecieEnFoto = vi.hoisted(() => vi.fn());
const leerCierresDeSenales = vi.hoisted(() => vi.fn());
const leerCierresDeLaVentana = vi.hoisted(() => vi.fn());
vi.mock("@/datos-oficiales/decretos/leer", () => ({ proximosPorMonedaDeEspecieEnFoto }));
vi.mock("@/operar/senales-servidor/leer-historia", () => ({ leerCierresDeSenales }));
vi.mock("@/operar/senales-servidor/leer-ventana-historia", () => ({ leerCierresDeLaVentana }));

import * as ensamblar from "@/operar/senales-servidor/ensamblar";
import { esFilaDeUmbrales } from "@/operar/senales/umbrales";
import { D } from "../senales/apoyo/tarifas.ficticio";
import { VALORES_V1_FICTICIOS } from "../senales/apoyo/lector-doble.ficticio";

const HOY = new Date("2026-12-07T00:00:00Z");
const entrada: ensamblar.EntradaSenalesDueno = {
  instrumentoId: "ins-a", nemotecnico: "FICTA", lado: "COMPRA", cantidad: 10n, precio: D("100"), tenencia: 0n, hoy: HOY, tarifas: {},
  calendario: { noHabiles: new Set<string>(), aniosCubiertos: new Set([2026]) }, costo: null, punta: null, corrida: { estado: "OCUPADO" },
};
const dec = (n: number) => ({ toNumber: () => n });
const FILA_BD = { id: "umbrales-ficticio-5", version: 5, dividendoDiasAviso: 15, comisionPctAviso: dec(1), historiaDistanciaPctAviso: dec(10), puntasDiferenciaPctAviso: dec(2), puntasBandaPct: dec(1), puntasBandaToleranciaPct: dec(0.5) };
const txCon = (fila: unknown) => ({ umbralSenalVersion: { findFirst: async () => fila } }) as never;
const refDe = (s: unknown) => (ensamblar as unknown as { umbralesDeSenales: (x: unknown) => unknown }).umbralesDeSenales(s);

beforeEach(() => {
  proximosPorMonedaDeEspecieEnFoto.mockReset().mockResolvedValue({ pesos: [], usd: [] });
  leerCierresDeSenales.mockReset().mockResolvedValue({ cierres: [], noVerificados: 0 });
  leerCierresDeLaVentana.mockReset().mockResolvedValue([]);
});

describe("umbralesDeSenales · la fila marcada de las señales del ensamblador", () => {
  it("con fila en la tabla: la MISMA fila marcada que leyó el ensamblador (id y versión de la tabla)", async () => {
    const s = await ensamblar.senalesDelDueno(txCon(FILA_BD), entrada);
    const fila = refDe(s) as { id: string; version: number };
    expect(fila).not.toBeNull();
    expect(esFilaDeUmbrales(fila)).toBe(true);
    expect({ id: fila.id, version: fila.version }).toEqual({ id: "umbrales-ficticio-5", version: 5 });
    expect(VALORES_V1_FICTICIOS.version).toBe(1); // la fila no es la del doble por omisión: es la de ESTA tabla
  });
  it("sin fila: null, y las líneas 1, 2, 5 y 7 dicen SIN_UMBRALES", async () => {
    const s = await ensamblar.senalesDelDueno(txCon(null), entrada);
    expect(refDe(s)).toBeNull();
    expect(s.lista.filter((l) => l.estado === "SIN_DATO" && l.motivoSinDato === "SIN_UMBRALES").map((l) => l.clave)).toEqual(["dividendo", "comision", "historia", "puntas"]);
  });
  it("cada llamada trae SU fila: dos tablas distintas no se mezclan", async () => {
    const a = await ensamblar.senalesDelDueno(txCon(FILA_BD), entrada);
    const b = await ensamblar.senalesDelDueno(txCon({ ...FILA_BD, id: "umbrales-ficticio-6", version: 6 }), entrada);
    expect((refDe(a) as { version: number }).version).toBe(5);
    expect((refDe(b) as { version: number }).version).toBe(6);
  });
  it("unas señales que no salieron del ensamblador (una copia por JSON de las reales) no traen fila: null, nunca una inventada", async () => {
    const real = await ensamblar.senalesDelDueno(txCon(FILA_BD), entrada);
    expect(refDe(real)).not.toBeNull();
    expect(refDe(JSON.parse(JSON.stringify(real)))).toBeNull();
  });
});
