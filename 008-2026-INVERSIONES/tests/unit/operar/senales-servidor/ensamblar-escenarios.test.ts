// E3b (b) · B3 y B4 · U4, U5 (parte del ensamblador). El ensamblador recibe la corrida del motor ya hecha, arma la señal 8 con la MISMA señal 3 que va a la lista (la MISMA instancia, `toBe`) y, desde B4, la pone
// EN LA LISTA (la octava, al final; sale por `copiarSenalesDueno`, nada de WeakMap aparte). Rojo primero en B4: la lista traía 7 y la 8 salía por `escenariosDeSenales`. Datos FICTICIOS.
// Mutaciones que muerden: recalcular la señal 3 con otra cantidad (RangeError «la señal 3 no es la de esta orden»); la 8 con otra orden; la 8 fuera de la lista (rompe «8 claves»); el WeakMap que queda (PERMANENTE);
// la 8 antes de las puntas (rompe el orden); la señal 8 que no pasa `validarSenal` (rompe la frontera).
import { readFileSync } from "node:fs";
import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const proximosPorMonedaDeEspecieEnFoto = vi.hoisted(() => vi.fn());
const leerCierresDeSenales = vi.hoisted(() => vi.fn());
const leerCierresDeLaVentana = vi.hoisted(() => vi.fn());
vi.mock("@/datos-oficiales/decretos/leer", () => ({ proximosPorMonedaDeEspecieEnFoto }));
vi.mock("@/operar/senales-servidor/leer-historia", () => ({ leerCierresDeSenales }));
vi.mock("@/operar/senales-servidor/leer-ventana-historia", () => ({ leerCierresDeLaVentana }));
const visto = vi.hoisted(() => ({ noPerder: null as unknown, llamadasNoPerder: 0, entradaOcho: null as unknown, salidaOcho: null as unknown, forjar: false }));
vi.mock("@/operar/senales/no-perder", async (importar) => {
  const real = await importar<typeof import("@/operar/senales/no-perder")>();
  return { ...real, senalNoPerder: (...a: Parameters<typeof real.senalNoPerder>) => { const s = real.senalNoPerder(...a); visto.noPerder = s; visto.llamadasNoPerder += 1; return s; } };
});
vi.mock("@/operar/senales/escenarios", async (importar) => {
  const real = await importar<typeof import("@/operar/senales/escenarios")>();
  return { ...real, senalEscenarios: (e: Parameters<typeof real.senalEscenarios>[0]) => { visto.entradaOcho = e; const s = real.senalEscenarios(e); visto.salidaOcho = s; return visto.forjar ? { ...s } : s; } };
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
/** La 8 de la copia: la línea `escenarios` de la lista (la misma que sale al HTTP y a la fila). */
const ocho = (s: Awaited<ReturnType<typeof senalesDelDueno>>) => por(s, "escenarios") as unknown as { clave: string; estado: string; valor: { lado: string; referencia: string; plazos: { meses: number; estado: string }[] } | null; motivoSinDato: string | null; umbral: unknown };

beforeEach(() => {
  proximosPorMonedaDeEspecieEnFoto.mockReset().mockResolvedValue({ pesos: [], usd: [] });
  leerCierresDeSenales.mockReset().mockResolvedValue({ cierres: [], noVerificados: 0 });
  leerCierresDeLaVentana.mockReset().mockResolvedValue(Array.from({ length: 231 }, (_, a) => cierre(a)).reverse());
  visto.noPerder = null;
  visto.llamadasNoPerder = 0;
  visto.entradaOcho = null;
  visto.salidaOcho = null;
  visto.forjar = false;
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
    if (o.estado !== "INFORMATIVA" || o.valor === null) throw new Error(`se esperaba INFORMATIVA y llegó ${o.estado}`);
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
  it("B4 · la 8 ESTÁ en la lista: la copia trae 8 claves en el orden de la v3, la 8 la última, y la versión es la misma «senales-v3»", async () => {
    const s = await senalesDelDueno(txCon(), base());
    expect(s.lista.map((l) => l.clave)).toEqual([...ORDEN_SENALES_V3]);
    expect(s.lista).toHaveLength(8);
    expect(s.lista.at(-1)!.clave).toBe("escenarios");
    expect(s.version).toBe("senales-v3");
    expect(ORDEN_SENALES_V3).toHaveLength(8);
  });
  it("la 8 de la lista es la que armó `senalEscenarios` (mismo contenido: no se recalcula ni se reescribe en la copia)", async () => {
    const s = await senalesDelDueno(txCon(), base());
    const armada = visto.salidaOcho as { estado: string; valor: unknown };
    expect(JSON.parse(JSON.stringify(ocho(s)))).toEqual({ clave: "escenarios", estado: armada.estado, valor: armada.valor, umbral: null, motivoSinDato: null });
  });
  it("sin tarifa de venta: la señal 3 sale SIN_DATO y la 8 SIN_DATO «TARIFA» (no lanza); las otras 7 siguen", async () => {
    const s = await senalesDelDueno(txCon(), base({ tarifas: {} }));
    expect(s.lista).toHaveLength(8);
    expect(ocho(s)).toMatchObject({ estado: "SIN_DATO", motivoSinDato: "TARIFA", valor: null });
  });
  it("B6b · compra con la señal 3 SIN_DATO «TARIFA_INVIABLE» y la tarifa de venta PRESENTE: la 8 sale SIN_DATO «TARIFA» (no lanza ni degrada); las otras 7 siguen y la lista trae 8 claves", async () => {
    const tarifas = dosLados({ porcentaje: D("100"), ivaPct: D("0"), minimoPorOrden: D("0") });
    expect(tarifas.VENTA).toBeDefined();
    const s = await senalesDelDueno(txCon(), base({ tarifas }));
    expect(por(s, "no-perder")).toMatchObject({ estado: "SIN_DATO", motivoSinDato: "TARIFA_INVIABLE" });
    expect(ocho(s)).toEqual({ clave: "escenarios", estado: "SIN_DATO", valor: null, umbral: null, motivoSinDato: "TARIFA" });
    expect(s.lista.map((l) => l.clave)).toEqual([...ORDEN_SENALES_V3]);
    expect(s.lista).toHaveLength(8);
    expect(s.lista.slice(0, 7).map((l) => l.clave)).not.toContain("escenarios");
    expect(por(s, "comision").estado).not.toBe("SIN_DATO");
  });
  it.each([
    ["HISTORIA_INSUFICIENTE (249 cierres: no llega al plazo de 3 meses)", { estado: "CORRIDA", escenarios: CORRIDA_REAL.escenarios, cierres: 249 } as CorridaEscenarios, "HISTORIA_INSUFICIENTE"],
    ["SIN_CIERRES (0 cierres)", { estado: "CORRIDA", escenarios: CORRIDA_REAL.escenarios, cierres: 0 } as CorridaEscenarios, "SIN_CIERRES"],
    ["OCUPADO", { estado: "OCUPADO" } as CorridaEscenarios, "OCUPADO"],
    ["NO_CALCULADA (FALLO)", { estado: "FALLO" } as CorridaEscenarios, "NO_CALCULADA"],
  ])("compra, 8 SIN_DATO %s: sale por la lista con ese motivo, sin valor ni umbral", async (_nombre, corrida, motivo) => {
    const s = await senalesDelDueno(txCon(), base({ corrida }));
    expect(ocho(s)).toEqual({ clave: "escenarios", estado: "SIN_DATO", valor: null, umbral: null, motivoSinDato: motivo });
    expect(s.lista).toHaveLength(8);
  });
  it("venta INFORMATIVA y venta SIN_DATO «TARIFA» (sin tarifa de venta): las dos salen por la lista", async () => {
    const con = { lado: "VENTA", cantidad: 10n, tenencia: 10n, costo: { costoConComision: D("1400"), cantidad: 10n } } as const;
    expect(ocho(await senalesDelDueno(txCon(), base(con)))).toMatchObject({ estado: "INFORMATIVA", valor: { lado: "VENTA" } });
    expect(ocho(await senalesDelDueno(txCon(), base({ ...con, tarifas: {} })))).toMatchObject({ estado: "SIN_DATO", motivoSinDato: "TARIFA" });
  });
  it("la 8 que va a la lista pasó por `validarSenal` (la frontera D10): una 8 sin constructor rompe el bloque entero (lanza, quien llama degrada SENALES)", async () => {
    // el mock de `senalEscenarios` devuelve una copia por spread (no salió de un constructor): `validarSenal` la rechaza.
    visto.forjar = true;
    await expect(senalesDelDueno(txCon(), base())).rejects.toThrow(TypeError);
    visto.forjar = false;
  });
});

describe("U5 · la corrida que no hay: OCUPADO y FALLO dejan la 8 SIN_DATO y las otras 7 señales siguen", () => {
  it("OCUPADO → la 8 SIN_DATO «OCUPADO»", async () => {
    const s = await senalesDelDueno(txCon(), base({ corrida: { estado: "OCUPADO" } }));
    expect(ocho(s)).toMatchObject({ estado: "SIN_DATO", motivoSinDato: "OCUPADO" });
    expect(s.lista).toHaveLength(8);
  });
  it("FALLO (del lector o del motor) → la 8 SIN_DATO «NO_CALCULADA», distinta de OCUPADO; las otras 7 de la lista intactas (iguales a las de una corrida real)", async () => {
    const conFallo = await senalesDelDueno(txCon(), base({ corrida: { estado: "FALLO" } }));
    const conCorrida = await senalesDelDueno(txCon(), base());
    expect(ocho(conFallo)).toMatchObject({ estado: "SIN_DATO", motivoSinDato: "NO_CALCULADA", valor: null, umbral: null });
    expect(JSON.stringify(conFallo.lista.slice(0, 7))).toBe(JSON.stringify(conCorrida.lista.slice(0, 7)));
  });
});

describe("D10 · un defecto en la señal 8 (no un dato que falta) lanza y SENALES cae entero: queda dicho y probado", () => {
  it("una corrida OK sin las trayectorias de un plazo es un defecto de quien llama: `senalesDelDueno` lanza RangeError (quien llama degrada SENALES; las 7 no salen)", async () => {
    const mala = { ...CORRIDA_REAL, escenarios: { ...CORRIDA_REAL.escenarios, precios: new Map([[1, new Float64Array([1])]]) } } as unknown as CorridaEscenarios;
    await expect(senalesDelDueno(txCon(), base({ corrida: mala }))).rejects.toThrow(RangeError);
  });
});

// B6a · M7/a · la guarda de 4 KiB del ensamblador (`exigirTopeDeBytes(copia)` dentro de `senalesDelDueno`): hasta ahora ninguna prueba la mordía (las de tope llamaban a `exigirTopeDeBytes` directo y medían que el ensamblado real cabe).
// `senalesDelDueno` recibe el tope como tercer parámetro OPCIONAL (por omisión `TOPE_BYTES_SENALES`, 4096, que no cambia): aquí se fuerza el bloque sobre el tope y se exige que LANCE.
describe("B6a · M7/a · el ensamblador rechaza el bloque que llega o pasa del tope de bytes", () => {
  const octetos = (s: unknown): number => Buffer.byteLength(JSON.stringify(s), "utf8");
  it("con el tope real (4096) el ensamblado de siempre no lanza y mide menos que el tope", async () => {
    const s = await senalesDelDueno(txCon(), base());
    expect(octetos(s)).toBeLessThan(ensamblar.TOPE_BYTES_SENALES);
    expect(ensamblar.TOPE_BYTES_SENALES).toBe(4096);
  });
  it("con un tope por debajo de lo que mide el bloque, `senalesDelDueno` LANZA RangeError (quien llama pone `senales: null` y degrada SENALES)", async () => {
    await expect(senalesDelDueno(txCon(), base(), 100)).rejects.toThrow(RangeError);
    await expect(senalesDelDueno(txCon(), base(), 100)).rejects.toThrow("Señales: el bloque pasa del tope de bytes.");
  });
  it("el borde es exacto: con el tope igual a lo que mide el bloque lanza (se rechaza al LLEGAR) y con uno más no", async () => {
    const medido = octetos(await senalesDelDueno(txCon(), base()));
    await expect(senalesDelDueno(txCon(), base(), medido)).rejects.toThrow(RangeError);
    await expect(senalesDelDueno(txCon(), base(), medido + 1)).resolves.toMatchObject({ version: "senales-v3" });
  });
  it("lanza también con la 8 sin dato y en venta (la guarda es de la copia entera, no de la 8)", async () => {
    await expect(senalesDelDueno(txCon(), base({ corrida: { estado: "OCUPADO" } }), 100)).rejects.toThrow(RangeError);
    await expect(senalesDelDueno(txCon(), base({ lado: "VENTA", tenencia: 10n, costo: { costoConComision: D("1400"), cantidad: 10n } }), 100)).rejects.toThrow(RangeError);
  });
});

describe("B4 · una sola vía para la 8: la lista (el puente de B3 ya no existe)", () => {
  const fuente = readFileSync(new URL("../../../../src/operar/senales-servidor/ensamblar.ts", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  it("cada copia trae SU 8 en la lista: dos copias distintas, dos 8 distintas; `copiarSenalesDueno` las copió (no son la instancia del dominio)", async () => {
    const a = await senalesDelDueno(txCon(), base());
    const deA = visto.salidaOcho;
    const b = await senalesDelDueno(txCon(), base({ corrida: { estado: "OCUPADO" } }));
    expect(ocho(a)).not.toBe(deA);
    expect(ocho(a).estado).toBe("INFORMATIVA");
    expect(ocho(b).motivoSinDato).toBe("OCUPADO");
    expect(ocho(a)).not.toBe(ocho(b));
  });
  it("el único WeakMap que queda en el ensamblador es el de los umbrales", () => {
    expect([...fuente.matchAll(/new WeakMap<[^>]*>/g)].map((m) => m[0])).toEqual(["new WeakMap<SenalesDueno, UmbralesSenales | null>"]);
  });
});

// ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
// PUENTE B3 → B4 · la prueba PERMANENTE de B3, intacta: si la 8 ya está en `ORDEN_SENALES_V3`, `escenariosDeSenales` y `ESCENARIOS_DE_LA_COPIA` no pueden seguir en `ensamblar.ts` (dos caminos para la misma señal).
// (La otra, «[B4 LA INVIERTE]», describía el estado de B3 —la 8 fuera de la lista— y B4 la borró; lo invertido está arriba: la 8 SÍ está en la lista.)
// ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
describe("PUENTE B3→B4 (D-B3-3)", () => {
  const fuente = readFileSync(new URL("../../../../src/operar/senales-servidor/ensamblar.ts", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const octavaEnLaLista = (ORDEN_SENALES_V3 as readonly string[]).includes("escenarios");

  it("[PERMANENTE] si la 8 ya está en `ORDEN_SENALES_V3`, el WeakMap y `escenariosDeSenales` se borraron de `ensamblar.ts`", () => {
    if (!octavaEnLaLista) return;
    expect(typeof (ensamblar as Record<string, unknown>)["escenariosDeSenales"]).toBe("undefined");
    expect(fuente).not.toMatch(/ESCENARIOS_DE_LA_COPIA/);
    expect(fuente).not.toMatch(/escenariosDeSenales/);
  });
  it("la guarda de arriba no es ciega: la 8 SÍ está en `ORDEN_SENALES_V3` (si no, la prueba permanente pasaría sin mirar nada)", () => {
    expect(octavaEnLaLista).toBe(true);
  });
});
