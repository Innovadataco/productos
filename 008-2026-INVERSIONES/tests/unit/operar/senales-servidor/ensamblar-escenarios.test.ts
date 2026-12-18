// E3b (b) · B3 · U4, U5 (parte del ensamblador) y el PUENTE B3→B4 (D-B3-3). El ensamblador recibe la corrida del motor ya hecha, arma la señal 8 con la MISMA señal 3 que va a la lista (la MISMA instancia, `toBe`) y la entrega a B4
// por un WeakMap (`escenariosDeSenales(copia)`), SIN meterla en la lista (el orden y el DTO de 7 claves son de B4). Rojo primero: ni la entrada `corrida` ni `escenariosDeSenales` existían. Datos FICTICIOS.
// Mutaciones que muerden: recalcular la señal 3 con otra cantidad (RangeError «la señal 3 no es la de esta orden»); la 8 con otra orden; la 8 dentro de la lista (rompe «7 claves»); el WeakMap que queda cuando la 8 ya está en `ORDEN_SENALES_V3`.
import { readFileSync } from "node:fs";
import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const proximosPorMonedaDeEspecieEnFoto = vi.hoisted(() => vi.fn());
const leerCierresDeSenales = vi.hoisted(() => vi.fn());
const leerCierresDeLaVentana = vi.hoisted(() => vi.fn());
vi.mock("@/datos-oficiales/decretos/leer", () => ({ proximosPorMonedaDeEspecieEnFoto }));
vi.mock("@/operar/senales-servidor/leer-historia", () => ({ leerCierresDeSenales }));
vi.mock("@/operar/senales-servidor/leer-ventana-historia", () => ({ leerCierresDeLaVentana }));
const visto = vi.hoisted(() => ({ noPerder: null as unknown, llamadasNoPerder: 0, entradaOcho: null as unknown, salidaOcho: null as unknown }));
vi.mock("@/operar/senales/no-perder", async (importar) => {
  const real = await importar<typeof import("@/operar/senales/no-perder")>();
  return { ...real, senalNoPerder: (...a: Parameters<typeof real.senalNoPerder>) => { const s = real.senalNoPerder(...a); visto.noPerder = s; visto.llamadasNoPerder += 1; return s; } };
});
vi.mock("@/operar/senales/escenarios", async (importar) => {
  const real = await importar<typeof import("@/operar/senales/escenarios")>();
  return { ...real, senalEscenarios: (e: Parameters<typeof real.senalEscenarios>[0]) => { visto.entradaOcho = e; const s = real.senalEscenarios(e); visto.salidaOcho = s; return s; } };
});

import * as ensamblar from "@/operar/senales-servidor/ensamblar";
import { senalesDelDueno, type EntradaSenalesDueno } from "@/operar/senales-servidor/ensamblar";
import type { CorridaEscenarios } from "@/operar/senales/escenarios";
import { ORDEN_SENALES_V3 } from "@/operar/senales/orden-senales";
import type { CierreDelDia } from "@/operar/senales/tendencia";
import { escenariosReales } from "../senales/apoyo/escenarios.ficticio";
import { D, dosLados } from "../senales/apoyo/tarifas.ficticio";

const DIA_MS = 86_400_000;
const HOY = new Date("2026-12-07T00:00:00Z");
const dec = (n: number) => ({ toNumber: () => n });
const FILA_BD = { id: "umbrales-ficticio-7", version: 7, dividendoDiasAviso: 15, comisionPctAviso: dec(1), historiaDistanciaPctAviso: dec(10), puntasDiferenciaPctAviso: dec(2), puntasBandaPct: dec(1), puntasBandaToleranciaPct: dec(0.5) };
const txCon = () => ({ umbralSenalVersion: { findFirst: async () => FILA_BD } }) as never;
const cierre = (atras: number): CierreDelDia => ({ dia: new Date(HOY.getTime() - atras * DIA_MS).toISOString().slice(0, 10), precio: D(150) });
const CORRIDA_REAL = (() => {
  const escenarios = escenariosReales({ dias: 520, cantidad: 0 });
  if (escenarios.estado !== "OK") throw new Error("se esperaba OK");
  return { estado: "CORRIDA", escenarios, cierres: escenarios.dias } as const satisfies CorridaEscenarios;
})();
const base = (cambios: Partial<EntradaSenalesDueno> = {}): EntradaSenalesDueno => ({
  instrumentoId: "ins-a", nemotecnico: "FICTA", lado: "COMPRA", cantidad: 10n, precio: D("150"), tenencia: 0n, hoy: HOY, tarifas: dosLados(),
  calendario: { noHabiles: new Set<string>(), aniosCubiertos: new Set([2026]) }, costo: null, punta: null, corrida: CORRIDA_REAL, ...cambios,
});
const por = (s: Awaited<ReturnType<typeof senalesDelDueno>>, clave: string) => s.lista.find((l) => l.clave === clave)!;
const ocho = (s: Parameters<typeof ensamblar.escenariosDeSenales>[0]) => {
  const o = ensamblar.escenariosDeSenales(s);
  if (o === null) throw new Error("no hay señal 8 para esa copia");
  return o;
};

beforeEach(() => {
  proximosPorMonedaDeEspecieEnFoto.mockReset().mockResolvedValue({ pesos: [], usd: [] });
  leerCierresDeSenales.mockReset().mockResolvedValue({ cierres: [], noVerificados: 0 });
  leerCierresDeLaVentana.mockReset().mockResolvedValue(Array.from({ length: 231 }, (_, a) => cierre(a)).reverse());
  visto.noPerder = null;
  visto.llamadasNoPerder = 0;
  visto.entradaOcho = null;
  visto.salidaOcho = null;
});

describe("U4 · la señal 8 usa la MISMA señal 3 que la lista", () => {
  it("compra: la señal 3 que recibe la 8 es, `toBe`, la instancia que `senalNoPerder` calculó para la lista (no una recalculada)", async () => {
    await senalesDelDueno(txCon(), base());
    const entrada = visto.entradaOcho as { orden: { lado: string; noPerder: unknown } };
    expect(entrada.orden.lado).toBe("COMPRA");
    expect(visto.noPerder).not.toBeNull();
    expect(visto.llamadasNoPerder, "la señal 3 se calcula UNA vez por simulación (la 8 no la recalcula, ni con la misma orden)").toBe(1);
    expect(entrada.orden.noPerder).toBe(visto.noPerder);
  });
  it("compra: la referencia de la 8 es el precio de la señal 3 de la copia (2 decimales) y las cifras salen de la corrida entregada", async () => {
    const s = await senalesDelDueno(txCon(), base());
    const noPerder = por(s, "no-perder") as { valor: { precio: string } };
    const o = ocho(s);
    if (o.estado !== "INFORMATIVA") throw new Error(`se esperaba INFORMATIVA y llegó ${o.estado}`);
    expect(o.valor.lado).toBe("COMPRA");
    expect(o.valor.referencia).toBe(new Prisma.Decimal(noPerder.valor.precio).toFixed(2));
    expect(o.valor.plazos.map((p) => p.estado)).toEqual(["OK", "OK", "OK", "OK"]);
    expect(o.valor.plazos.map((p) => p.meses)).toEqual([1, 3, 6, 12]);
  });
  it("venta: la 8 es de lado VENTA, sin señal 3 (la referencia es lo que recibe hoy), y la orden es la del pedido", async () => {
    const s = await senalesDelDueno(txCon(), base({ lado: "VENTA", cantidad: 10n, tenencia: 10n, costo: { costoConComision: D("1400"), cantidad: 10n } }));
    const entrada = visto.entradaOcho as { orden: { lado: string; cantidad: bigint; precio: Prisma.Decimal; noPerder?: unknown } };
    expect(entrada.orden.lado).toBe("VENTA");
    expect(entrada.orden.cantidad).toBe(10n);
    expect(entrada.orden.precio.toFixed()).toBe("150");
    expect("noPerder" in entrada.orden).toBe(false);
    const o = ocho(s);
    expect(o.estado).toBe("INFORMATIVA");
    expect(o.valor?.lado).toBe("VENTA");
  });
  it("la 8 NO está en la lista: la copia sigue con 7 claves en el orden de la v3 (el DTO de 8 es de B4)", async () => {
    const s = await senalesDelDueno(txCon(), base());
    expect(s.lista.map((l) => l.clave)).toEqual([...ORDEN_SENALES_V3]);
    expect(s.lista).toHaveLength(7);
    expect(s.lista.some((l) => (l.clave as string) === "escenarios")).toBe(false);
  });
  it("sin tarifa de venta: la señal 3 sale SIN_DATO y la 8 SIN_DATO «TARIFA» (no lanza); las otras 7 siguen", async () => {
    const s = await senalesDelDueno(txCon(), base({ tarifas: {} }));
    expect(s.lista).toHaveLength(7);
    expect(ocho(s)).toMatchObject({ estado: "SIN_DATO", motivoSinDato: "TARIFA", valor: null });
  });
});

describe("U5 · la corrida que no hay: OCUPADO y FALLO dejan la 8 SIN_DATO y las otras 7 señales siguen", () => {
  it("OCUPADO → la 8 SIN_DATO «OCUPADO»", async () => {
    const s = await senalesDelDueno(txCon(), base({ corrida: { estado: "OCUPADO" } }));
    expect(ocho(s)).toMatchObject({ estado: "SIN_DATO", motivoSinDato: "OCUPADO" });
    expect(s.lista).toHaveLength(7);
  });
  it("FALLO (del lector o del motor) → la 8 SIN_DATO «NO_CALCULADA», distinta de OCUPADO; las 7 de la lista intactas (iguales a las de una corrida real)", async () => {
    const conFallo = await senalesDelDueno(txCon(), base({ corrida: { estado: "FALLO" } }));
    const conCorrida = await senalesDelDueno(txCon(), base());
    expect(ocho(conFallo)).toMatchObject({ estado: "SIN_DATO", motivoSinDato: "NO_CALCULADA", valor: null, umbral: null, color: "NEUTRO" });
    expect(JSON.stringify(conFallo.lista)).toBe(JSON.stringify(conCorrida.lista));
  });
});

describe("D10 · un defecto en la señal 8 (no un dato que falta) lanza y SENALES cae entero: queda dicho y probado", () => {
  it("una corrida OK sin las trayectorias de un plazo es un defecto de quien llama: `senalesDelDueno` lanza RangeError (quien llama degrada SENALES; las 7 no salen)", async () => {
    const mala = { ...CORRIDA_REAL, escenarios: { ...CORRIDA_REAL.escenarios, precios: new Map([[1, new Float64Array([1])]]) } } as unknown as CorridaEscenarios;
    await expect(senalesDelDueno(txCon(), base({ corrida: mala }))).rejects.toThrow(RangeError);
  });
});

describe("D-B3-3 · el WeakMap que entrega la 8 a B4", () => {
  it("`escenariosDeSenales` entrega la 8 de ESA copia y null para algo que no salió del ensamblador", async () => {
    const a = await senalesDelDueno(txCon(), base());
    const deA = visto.salidaOcho;
    const b = await senalesDelDueno(txCon(), base({ corrida: { estado: "OCUPADO" } }));
    expect(deA).not.toBeNull();
    expect(ensamblar.escenariosDeSenales(a)).toBe(deA);
    expect(ensamblar.escenariosDeSenales(b)).toBe(visto.salidaOcho);
    expect(ensamblar.escenariosDeSenales(a)).not.toBe(ensamblar.escenariosDeSenales(b));
    expect(ocho(a).estado).toBe("INFORMATIVA");
    expect(ocho(b).motivoSinDato).toBe("OCUPADO");
    expect(ensamblar.escenariosDeSenales({ soy: "una copia inventada" } as never)).toBeNull();
  });
});

// ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
// PUENTE B3 → B4 · estas dos pruebas son el contrato del traspaso. La PRIMERA describe el estado de B3 y B4 la BORRA (o la invierte) al meter la 8 en `ORDEN_SENALES_V3`; la SEGUNDA es permanente:
// si la 8 ya está en la lista, `escenariosDeSenales` y `ESCENARIOS_DE_LA_COPIA` no pueden seguir en `ensamblar.ts` (dos caminos para la misma señal). Falla si B4 deja el WeakMap.
// ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
describe("PUENTE B3→B4 (D-B3-3)", () => {
  const fuente = readFileSync(new URL("../../../../src/operar/senales-servidor/ensamblar.ts", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const octavaEnLaLista = (ORDEN_SENALES_V3 as readonly string[]).includes("escenarios");

  it("[B4 LA INVIERTE] estado de B3: la 8 todavía NO está en `ORDEN_SENALES_V3` y por eso existe el puente `escenariosDeSenales`", () => {
    expect(octavaEnLaLista).toBe(false);
    expect(typeof ensamblar.escenariosDeSenales).toBe("function");
    expect(fuente).toMatch(/ESCENARIOS_DE_LA_COPIA/);
  });
  it("[PERMANENTE] si la 8 ya está en `ORDEN_SENALES_V3`, el WeakMap y `escenariosDeSenales` se borraron de `ensamblar.ts`", () => {
    if (!octavaEnLaLista) return;
    expect(typeof (ensamblar as Record<string, unknown>)["escenariosDeSenales"]).toBe("undefined");
    expect(fuente).not.toMatch(/ESCENARIOS_DE_LA_COPIA/);
    expect(fuente).not.toMatch(/escenariosDeSenales/);
  });
});
