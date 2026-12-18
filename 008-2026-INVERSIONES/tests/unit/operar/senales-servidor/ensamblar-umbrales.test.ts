// E3' T3 · el ensamblador lee la fila de umbrales (H6: en secuencia) y la pasa a las señales 1, 2 y 7. Sin fila: SIN_DATO «SIN_UMBRALES». Si el lector lanza, rechaza
// (quien llama degrada SENALES). Rojo primero. Datos FICTICIOS.
import { beforeEach, describe, expect, it, vi } from "vitest";

const orden: string[] = [];
const proximosPorMonedaDeEspecieEnFoto = vi.hoisted(() => vi.fn());
const leerCierresDeSenales = vi.hoisted(() => vi.fn());
const leerCierresDeLaVentana = vi.hoisted(() => vi.fn());
vi.mock("@/datos-oficiales/decretos/leer", () => ({ proximosPorMonedaDeEspecieEnFoto }));
vi.mock("@/operar/senales-servidor/leer-historia", () => ({ leerCierresDeSenales }));
vi.mock("@/operar/senales-servidor/leer-ventana-historia", () => ({ leerCierresDeLaVentana }));

import { senalesDelDueno, type EntradaSenalesDueno } from "@/operar/senales-servidor/ensamblar";
import { D } from "../senales/apoyo/tarifas.ficticio";

const HOY = new Date("2026-12-07T00:00:00Z");
const entrada: EntradaSenalesDueno = {
  instrumentoId: "ins-a", nemotecnico: "FICTA", lado: "COMPRA", cantidad: 10n, precio: D("100"), tenencia: 0n, hoy: HOY, tarifas: {},
  calendario: { noHabiles: new Set<string>(), aniosCubiertos: new Set([2026]) }, costo: null, punta: null, corrida: { estado: "OCUPADO" },
};
const txCon = (findFirst: () => Promise<unknown>) => ({ umbralSenalVersion: { findFirst } }) as never;

/** Cada lectura anota «ini» y «fin» con una espera entre las dos: si dos lecturas corren a la vez (Promise.all), sus «ini» se juntan antes de algún «fin». */
const lectura = async <T>(nombre: string, resultado: T): Promise<T> => {
  orden.push(`ini:${nombre}`);
  await new Promise((r) => setTimeout(r, 5));
  orden.push(`fin:${nombre}`);
  return resultado;
};

beforeEach(() => {
  orden.length = 0;
  proximosPorMonedaDeEspecieEnFoto.mockReset().mockImplementation(() => lectura("decretos", { pesos: [], usd: [] }));
  leerCierresDeSenales.mockReset().mockImplementation(() => lectura("historia", { cierres: [], noVerificados: 0 }));
  leerCierresDeLaVentana.mockReset().mockImplementation(() => lectura("ventana", []));
});

describe("senalesDelDueno · la fila de umbrales", () => {
  it("sin fila: las señales 1, 2, 5 y 7 salen SIN_DATO «SIN_UMBRALES», sin umbral", async () => {
    const r = await senalesDelDueno(txCon(async () => null), entrada);
    const por = (clave: string) => r.lista.find((l) => l.clave === clave);
    for (const clave of ["dividendo", "comision", "historia", "puntas"]) expect(por(clave), clave).toMatchObject({ estado: "SIN_DATO", valor: null, umbral: null, motivoSinDato: "SIN_UMBRALES" });
  });
  it("el lector se llama una vez y las cuatro lecturas corren EN SECUENCIA (H6): cada una termina antes de que empiece la siguiente", async () => {
    const findFirst = vi.fn(() => lectura("umbrales", null));
    await senalesDelDueno(txCon(findFirst), entrada);
    expect(findFirst).toHaveBeenCalledTimes(1);
    expect(orden).toEqual(["ini:umbrales", "fin:umbrales", "ini:decretos", "fin:decretos", "ini:historia", "fin:historia", "ini:ventana", "fin:ventana"]);
  });
  it("si el lector lanza, rechaza con ese mismo error", async () => {
    const falla = new Error("base caída");
    await expect(senalesDelDueno(txCon(async () => Promise.reject(falla)), entrada)).rejects.toBe(falla);
  });
});
