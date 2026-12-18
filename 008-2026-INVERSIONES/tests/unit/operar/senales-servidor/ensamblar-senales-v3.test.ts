// E3b (a) · A4 · el ensamblador emite las OCHO señales de la v3 en su orden (`ORDEN_SENALES_V3`; la 8, `escenarios`, al final: B4): la 5 `historia` (con su lector propio de la ventana) y la 7 `puntas` con la banda del precio de trii marcado. Rojo primero.
// Los lectores de la base van con dobles; la fila de umbrales sale de `leerUmbralesSenales` con el doble de la tabla. Datos FICTICIOS.
import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const proximosPorMonedaDeEspecieEnFoto = vi.hoisted(() => vi.fn());
const leerCierresDeSenales = vi.hoisted(() => vi.fn());
const leerCierresDeLaVentana = vi.hoisted(() => vi.fn());
vi.mock("@/datos-oficiales/decretos/leer", () => ({ proximosPorMonedaDeEspecieEnFoto }));
vi.mock("@/operar/senales-servidor/leer-historia", () => ({ leerCierresDeSenales }));
vi.mock("@/operar/senales-servidor/leer-ventana-historia", () => ({ leerCierresDeLaVentana }));

import { exigirTopeDeBytes, senalesDelDueno, TOPE_BYTES_SENALES, type EntradaSenalesDueno } from "@/operar/senales-servidor/ensamblar";
import { ORDEN_SENALES_V3 } from "@/operar/senales/orden-senales";
import { VERSION_SENALES } from "@/operar/senales/version";
import type { CierreDelDia } from "@/operar/senales/tendencia";
import { D } from "../senales/apoyo/tarifas.ficticio";

const DIA_MS = 86_400_000;
const HOY = new Date("2026-12-07T00:00:00Z");
const diaAtras = (n: number): string => new Date(HOY.getTime() - n * DIA_MS).toISOString().slice(0, 10);
const cierre = (atras: number, precio: number | string): CierreDelDia => ({ dia: diaAtras(atras), precio: D(precio) });
const ascendente = (cierres: readonly CierreDelDia[]): readonly CierreDelDia[] => [...cierres].sort((a, b) => (a.dia < b.dia ? -1 : 1));
/** `n` cierres en días seguidos (hoy, ayer, …), todos a 150 salvo el máximo (200, hace 20 días) y el mínimo (100, hace 30). */
const serie = (n: number): readonly CierreDelDia[] => ascendente(Array.from({ length: n }, (_, a) => cierre(a, a === 20 ? 200 : a === 30 ? 100 : 150)));

const dec = (n: number) => ({ toNumber: () => n });
const FILA_BD = { id: "umbrales-ficticio-7", version: 7, dividendoDiasAviso: 15, comisionPctAviso: dec(1), historiaDistanciaPctAviso: dec(10), puntasDiferenciaPctAviso: dec(2), puntasBandaPct: dec(1), puntasBandaToleranciaPct: dec(0.5) };
const txCon = (fila: unknown = FILA_BD) => ({ umbralSenalVersion: { findFirst: async () => fila } }) as never;
const base: EntradaSenalesDueno = {
  instrumentoId: "ins-a", nemotecnico: "FICTA", lado: "COMPRA", cantidad: 10n, precio: D("150"), tenencia: 0n, hoy: HOY, tarifas: {},
  calendario: { noHabiles: new Set<string>(), aniosCubiertos: new Set([2026]) }, costo: null, punta: null, corrida: { estado: "OCUPADO" },
};
/** Un libro escrito por el dueño. Con el precio de trii de 2.000 y la banda de 1 % los límites son 1.980 y 2.020; la tolerancia de 0,5 % da ±9,9 y ±10,1. */
const libro = (compra: string, venta: string) => ({ estado: "OK", punta: { compra: D(compra), venta: D(venta), hora: "09:45" } }) as const;
/** 1.995 a 2.005: diferencia de 0,5 % (bajo el umbral de 2 %) y a más de la tolerancia de los dos límites. */
const PUNTA = libro("1995", "2005");
const por = (s: Awaited<ReturnType<typeof senalesDelDueno>>, clave: string) => s.lista.find((l) => l.clave === clave)!;

beforeEach(() => {
  proximosPorMonedaDeEspecieEnFoto.mockReset().mockResolvedValue({ pesos: [], usd: [] });
  leerCierresDeSenales.mockReset().mockResolvedValue({ cierres: [], noVerificados: 0 });
  leerCierresDeLaVentana.mockReset().mockResolvedValue(serie(231));
});

describe("senalesDelDueno · las ocho señales de la v3", () => {
  it("emite la versión vigente y las 8 claves EN EL ORDEN de la v3 (la 5 entre la ganancia real y la tendencia; la 8 al final)", async () => {
    const s = await senalesDelDueno(txCon(), base);
    expect(s.version).toBe(VERSION_SENALES);
    expect(s.version).toBe("senales-v3");
    expect(s.lista.map((l) => l.clave)).toEqual([...ORDEN_SENALES_V3]);
    expect(s.lista).toHaveLength(8);
  });

  it("la 5 con historia completa (231 cierres en la ventana): con valor y umbral; cuenta los cierres que usó", async () => {
    const h = por(await senalesDelDueno(txCon(), base), "historia");
    expect(h).toMatchObject({ estado: "SIN_AVISO", motivoSinDato: null, umbral: { valor: "10", unidad: "%" } });
    expect(h.valor).toMatchObject({ cierresEnVentana: 231, maximo52: { precio: "200" }, minimo52: { precio: "100" } });
  });

  it("la 5 mide contra el PRECIO DE LA ORDEN: a menos del 10 % del máximo avisa", async () => {
    const h = por(await senalesDelDueno(txCon(), { ...base, precio: D("185") }), "historia");
    expect(h).toMatchObject({ estado: "AVISO" });
    expect(h.valor).toMatchObject({ extremoCercano: "MAXIMO", distanciaCercanaPct: "7.5" });
  });

  it("la 5 con 2 cierres: SIN_DATO «HISTORIA_INSUFICIENTE» (con su umbral a la vista)", async () => {
    leerCierresDeLaVentana.mockResolvedValue(serie(2));
    const h = por(await senalesDelDueno(txCon(), base), "historia");
    expect(h).toMatchObject({ estado: "SIN_DATO", valor: null, motivoSinDato: "HISTORIA_INSUFICIENTE", umbral: { valor: "10" } });
  });

  it("sin fila de umbrales: la 5 y la 7 salen SIN_DATO «SIN_UMBRALES» sin umbral (también con la historia completa)", async () => {
    const s = await senalesDelDueno(txCon(null), { ...base, punta: PUNTA });
    for (const clave of ["historia", "puntas"]) expect(por(s, clave), clave).toMatchObject({ estado: "SIN_DATO", valor: null, umbral: null, motivoSinDato: "SIN_UMBRALES" });
  });

  it("la 5 se lee SE TENGA O NO la especie: con 0 acciones y con 40, el lector de la ventana corre y la 5 trae valor (spec l.136)", async () => {
    for (const tenencia of [0n, 40n]) {
      leerCierresDeLaVentana.mockClear();
      const h = por(await senalesDelDueno(txCon(), { ...base, tenencia }), "historia");
      expect(leerCierresDeLaVentana, `tenencia ${tenencia}`).toHaveBeenCalledTimes(1);
      expect(h.valor, `tenencia ${tenencia}`).not.toBeNull();
    }
  });

  it("el lector de la ventana recibe la instrumento y el MISMO `hoy` de la simulación (el mismo objeto Date que los demás lectores)", async () => {
    await senalesDelDueno(txCon(), base);
    expect(leerCierresDeLaVentana).toHaveBeenCalledTimes(1);
    expect(leerCierresDeLaVentana.mock.calls[0]![1]).toBe("ins-a");
    expect(leerCierresDeLaVentana.mock.calls[0]![2]).toBe(HOY);
    expect(leerCierresDeSenales.mock.calls[0]![2]).toBe(HOY);
  });

  it("el `hoy` de la señal es el del lector: el cierre de hace 364 días está DENTRO y el de hace 365 FUERA (un `hoy` corrido un día en la señal cambia el conteo)", async () => {
    const hasta198 = Array.from({ length: 199 }, (_, a) => cierre(a, 150));
    leerCierresDeLaVentana.mockResolvedValue(ascendente([...hasta198, cierre(364, 150)]));
    const dentro = por(await senalesDelDueno(txCon(), base), "historia");
    expect(dentro.valor).toMatchObject({ cierresEnVentana: 200 });
    leerCierresDeLaVentana.mockResolvedValue(ascendente([...hasta198, cierre(365, 150)]));
    const fuera = por(await senalesDelDueno(txCon(), base), "historia");
    expect(fuera).toMatchObject({ estado: "SIN_DATO", motivoSinDato: "HISTORIA_INSUFICIENTE" });
  });

  it("un cierre posterior a `hoy` en el lector es un defecto: el ensamblador lanza (quien llama degrada SENALES)", async () => {
    leerCierresDeLaVentana.mockResolvedValue(ascendente([...serie(231), { dia: "2026-12-08", precio: D(150) }]));
    await expect(senalesDelDueno(txCon(), base)).rejects.toThrow(RangeError);
  });

  it("si el lector de la ventana lanza, rechaza con ese mismo error", async () => {
    const falla = new Error("ventana caída");
    leerCierresDeLaVentana.mockRejectedValue(falla);
    await expect(senalesDelDueno(txCon(), base)).rejects.toBe(falla);
  });

  it("la 6 sigue leyendo el lector de los 250 (no la ventana): 250 cierres dan tendencia con valor", async () => {
    leerCierresDeSenales.mockResolvedValue({ cierres: serie(250), noVerificados: 3 });
    const s = await senalesDelDueno(txCon(), base);
    expect(por(s, "tendencia")).toMatchObject({ estado: "INFORMATIVA" });
    expect(s.historia).toEqual({ usados: 250, noVerificados: 3 });
  });
});

describe("senalesDelDueno · la banda de las puntas (T4)", () => {
  const MARCADO = { precio: D("2000"), escritoPorJelk: true } as const;

  it("SIN la marca (precioTrii null o ausente): la línea es el aviso de siempre con la banda SIN_PRECIO_TRII", async () => {
    for (const precioTrii of [undefined, null]) {
      const p = por(await senalesDelDueno(txCon(), { ...base, punta: PUNTA, precioTrii }), "puntas");
      expect(p, String(precioTrii)).toMatchObject({ estado: "SIN_AVISO", valor: { banda: "SIN_PRECIO_TRII" } });
    }
  });

  it("CON la marca y las puntas lejos de los límites (1.980 y 2.020 con banda 1 % y tolerancia 0,5 %): REVISADA y su aviso", async () => {
    const p = por(await senalesDelDueno(txCon(), { ...base, punta: PUNTA, precioTrii: MARCADO }), "puntas");
    expect(p).toMatchObject({ estado: "SIN_AVISO", valor: { banda: "REVISADA" } });
  });

  it("CON la marca y una punta que coincide con un límite (compra 1.980, tolerancia 0,5 %): SIN_DATO «LIMITES_DE_BANDA», sin valor y con su umbral", async () => {
    const enLimite = libro("1980", "2005");
    const p = por(await senalesDelDueno(txCon(), { ...base, punta: enLimite, precioTrii: MARCADO }), "puntas");
    expect(p).toMatchObject({ estado: "SIN_DATO", valor: null, motivoSinDato: "LIMITES_DE_BANDA" });
  });

  it("la MISMA punta en el límite SIN la marca no sale LIMITES_DE_BANDA: la banda no se revisa", async () => {
    const enLimite = libro("1980", "2005");
    const p = por(await senalesDelDueno(txCon(), { ...base, punta: enLimite, precioTrii: null }), "puntas");
    expect(p).toMatchObject({ estado: "SIN_AVISO", valor: { banda: "SIN_PRECIO_TRII" } });
  });

  it("la tolerancia y la banda salen de la FILA de umbrales: con tolerancia 0 la punta 1.981 deja de coincidir con el límite 1.980", async () => {
    const cerca = libro("1981", "2005");
    const conTolerancia = por(await senalesDelDueno(txCon(), { ...base, punta: cerca, precioTrii: MARCADO }), "puntas");
    expect(conTolerancia).toMatchObject({ estado: "SIN_DATO", motivoSinDato: "LIMITES_DE_BANDA" });
    const sinTolerancia = por(await senalesDelDueno(txCon({ ...FILA_BD, puntasBandaToleranciaPct: dec(0) }), { ...base, punta: cerca, precioTrii: MARCADO }), "puntas");
    expect(sinTolerancia).toMatchObject({ estado: "SIN_AVISO", valor: { banda: "REVISADA" } });
  });
});

describe("senalesDelDueno · el tope de bytes con las ocho señales", () => {
  it("el bloque normal (con la 5 completa y la banda revisada) cabe muy por debajo de 4 KiB", async () => {
    const s = await senalesDelDueno(txCon(), { ...base, punta: PUNTA, precioTrii: { precio: D("2000"), escritoPorJelk: true } });
    expect(Buffer.byteLength(JSON.stringify(s), "utf8")).toBeLessThan(TOPE_BYTES_SENALES);
    expect(() => exigirTopeDeBytes(s)).not.toThrow();
  });
  it("un decimal enorme en el precio de la orden no pasa el tope por la 5 (peor caso de cifras): o cabe, o lanza el RangeError del tope", async () => {
    const precio = new Prisma.Decimal("99999999999999.999999");
    leerCierresDeLaVentana.mockResolvedValue(ascendente(Array.from({ length: 231 }, (_, a) => cierre(a, `${88888888888888 - a}.123456`))));
    const intento = senalesDelDueno(txCon(), { ...base, precio, punta: PUNTA, precioTrii: { precio, escritoPorJelk: true } });
    await expect(intento.then((s) => Buffer.byteLength(JSON.stringify(s), "utf8"))).resolves.toBeLessThan(TOPE_BYTES_SENALES);
  });
});
