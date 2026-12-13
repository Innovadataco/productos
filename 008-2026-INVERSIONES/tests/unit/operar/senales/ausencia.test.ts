// D-039 F2a-tipos · regla del Líder (07-12), cambiada por la GATE #3 de E3' (T3): sin fila de umbrales, las señales con umbral (1, 2 y 7) salen
// SIN_DATO «SIN_UMBRALES»: sin valor, sin color y sin umbral; nunca un umbral escrito en el código. Con fila: AVISO (rojo) o SIN_AVISO, con su umbral. Rojo primero. Datos FICTICIOS.
import { describe, expect, it } from "vitest";
import { leerPunta } from "@/operar/pantalla/punta";
import { proximos, type DecretoVigente } from "@/datos-oficiales/decretos/proximos";
import { senalComision } from "@/operar/senales/comision";
import { senalDividendo } from "@/operar/senales/dividendo";
import { senalPuntas } from "@/operar/senales/puntas";
import type { UmbralesSenales } from "@/operar/senales/tipos";
import { D, tarifaTrii } from "./apoyo/tarifas.ficticio";
import { filaDe, FILA_FICTICIA as FILA } from "./apoyo/umbrales.ficticio";

const comision = (q: bigint, umbrales: UmbralesSenales | null) => senalComision({ lado: "COMPRA", cantidad: q, precio: D("15100"), tarifas: { COMPRA: tarifaTrii() }, umbrales });
const puntas = (umbrales: UmbralesSenales | null, compra = "15120", venta = "15520") => senalPuntas({ punta: leerPunta(compra, venta, "10:35"), cantidad: 100n, umbrales });

/** Todo lo que viaja en la señal, aplanado a pares ruta=valor: nada de ahí puede venir de un umbral. */
const rutas = (v: unknown, base = ""): string[] =>
  v === null || typeof v !== "object" ? [`${base}=${String(v)}`] : Object.entries(v).flatMap(([k, x]) => rutas(x, `${base}.${k}`));

const SIN_UMBRALES = (clave: string) => ({ clave, estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: null, motivoSinDato: "SIN_UMBRALES" });

describe("ausencia · señal 2 sin fila de umbrales", () => {
  it("98 acciones (que con fila pasarían): SIN_DATO «SIN_UMBRALES», neutra, sin valor y sin umbral", () => {
    expect(comision(98n, null)).toEqual(SIN_UMBRALES("comision"));
  });
  it("ninguna ruta de la señal habla de umbral, aviso, total ni cantidadDesde, con cualquier cantidad", () => {
    for (const q of [1n, 10n, 98n, 99n, 1000n, 100_000n]) {
      const s = comision(q, null);
      expect(s.estado).toBe("SIN_DATO");
      expect(s.color).toBe("NEUTRO");
      expect(s.umbral).toBeNull();
      expect(s.valor).toBeNull();
      expect(JSON.stringify(s)).not.toMatch(/AVISO|ROJO|cantidadDesde|DESDE|NUNCA_BAJA|total|pct/);
      expect(rutas(s).some((r) => r.startsWith(".umbral=") && r !== ".umbral=null")).toBe(false);
    }
  });
  it("sin fila y sin tarifa: SIN_UMBRALES gana sobre TARIFA", () => {
    const s = senalComision({ lado: "COMPRA", cantidad: 98n, precio: D("15100"), tarifas: {}, umbrales: null });
    expect(s).toEqual(SIN_UMBRALES("comision"));
  });
  it("del lado VENTA sin fila: el mismo SIN_UMBRALES, con o sin la tarifa de venta", () => {
    expect(senalComision({ lado: "VENTA", cantidad: 98n, precio: D("15100"), tarifas: { VENTA: tarifaTrii("VENTA") }, umbrales: null })).toEqual(SIN_UMBRALES("comision"));
    expect(senalComision({ lado: "VENTA", cantidad: 98n, precio: D("15100"), tarifas: { COMPRA: tarifaTrii() }, umbrales: null })).toEqual(SIN_UMBRALES("comision"));
  });
  it("CONTROL POSITIVO · con fila la misma entrada trae umbral, AVISO en rojo y cantidadDesde", () => {
    const s = comision(98n, FILA);
    expect(s).toMatchObject({ estado: "AVISO", color: "ROJO", umbral: { valor: "1", unidad: "%" } });
    expect(s.valor).toMatchObject({ total: "14875", cantidadDesde: { tipo: "DESDE", cantidad: "99" } });
    expect(comision(99n, FILA)).toMatchObject({ estado: "SIN_AVISO", color: "NEUTRO", umbral: { valor: "1", unidad: "%" } });
  });
  it("con fila y sin tarifa: SIN_DATO TARIFA, con su umbral a la vista", () => {
    expect(senalComision({ lado: "COMPRA", cantidad: 98n, precio: D("15100"), tarifas: {}, umbrales: FILA })).toMatchObject({ estado: "SIN_DATO", motivoSinDato: "TARIFA", umbral: { valor: "1", unidad: "%" } });
  });
});

describe("ausencia · señal 7 sin fila de umbrales", () => {
  it("SIN_DATO «SIN_UMBRALES» con puntas válidas: sin valor, sin color y sin umbral", () => {
    expect(puntas(null)).toEqual(SIN_UMBRALES("puntas"));
  });
  it("con cualquier puntas escritas, incluso con una diferencia enorme, sigue sin valor, sin color y sin aviso", () => {
    for (const [compra, venta] of [["990", "1010"], ["100", "10000"]] as const) {
      const s = puntas(null, compra, venta);
      expect(s).toEqual(SIN_UMBRALES("puntas"));
      expect(JSON.stringify(s)).not.toMatch(/AVISO|ROJO|medio|diferencia/);
    }
  });
  it.each([
    ["FALTA_UNA", leerPunta("1000", "", "")],
    ["NO_VALIDA", leerPunta("abc", "1000", "")],
    ["COMPRA_MAYOR_QUE_VENTA", leerPunta("1100", "1000", "")],
    ["HORA_NO_VALIDA", leerPunta("1000", "1010", "25:99")],
  ])("libro ignorado por %s: SIN_UMBRALES gana sobre ese motivo, sin umbral", (_motivo, lectura) => {
    expect(senalPuntas({ punta: lectura, cantidad: 1n, umbrales: null })).toEqual(SIN_UMBRALES("puntas"));
  });
  it("sin puntas escritas y sin fila: SIN_UMBRALES gana sobre PUNTAS_NO_ESCRITAS", () => {
    expect(senalPuntas({ punta: null, cantidad: 1n, umbrales: null })).toEqual(SIN_UMBRALES("puntas"));
  });
  it("CONTROL POSITIVO · con fila la misma entrada trae umbral y AVISO en rojo (2,6 % > 2 %)", () => {
    const s = puntas(FILA);
    expect(s).toMatchObject({ estado: "AVISO", color: "ROJO", umbral: { valor: "2", unidad: "%" } });
    expect(s.valor).toMatchObject({ medio: "15320", diferencia: "400" });
  });
});

describe("ausencia · señal 1 sin fila de umbrales", () => {
  const hoy = new Date("2026-12-07T00:00:00Z");
  const decreto: DecretoVigente = {
    id: "dec-1", instrumentoId: "ins-a", nemotecnico: "FICTA", tipo: "ORDINARIO", cuota: 1, moneda: "COP", valorPorAccion: D("2.613719"),
    fechaAnuncio: new Date("2026-11-17T00:00:00Z"), fechaEx: new Date("2026-12-15T00:00:00Z"), fechaPago: new Date("2026-12-23T00:00:00Z"),
    referenciaOficial: "sfc:FICT-1", version: 1, vigente: true, anulada: false,
  };
  const dividendo = (umbrales: UmbralesSenales | null, lado: "COMPRA" | "VENTA" = "COMPRA") =>
    senalDividendo({ proximos: proximos([decreto], new Map(), hoy), especie: "FICTA", lado, cantidad: 10n, hoy, tenenciaActual: 10n, calendario: { noHabiles: new Set(), aniosCubiertos: new Set([2026]) }, umbrales });
  it("8 días (que con fila avisan): SIN_DATO «SIN_UMBRALES», sin valor ni umbral, y nada en el JSON habla de color, aviso o días de umbral", () => {
    for (const lado of ["COMPRA", "VENTA"] as const) {
      const s = dividendo(null, lado);
      expect(s).toEqual(SIN_UMBRALES("dividendo"));
      expect(JSON.stringify(s)).not.toMatch(/AVISO|ROJO|"unidad"/);
      expect(rutas(s).some((r) => r.startsWith(".umbral=") && r !== ".umbral=null")).toBe(false);
    }
  });
  it("sin fila y sin decreto: SIN_UMBRALES gana sobre SIN_DECRETO", () => {
    expect(senalDividendo({ proximos: [], especie: "FICTA", lado: "COMPRA", cantidad: 1n, hoy, tenenciaActual: 0n, calendario: { noHabiles: new Set(), aniosCubiertos: new Set([2026]) }, umbrales: null })).toEqual(SIN_UMBRALES("dividendo"));
  });
  it("CONTROL POSITIVO · con fila la misma entrada trae umbral en días y AVISO en rojo", () => {
    expect(dividendo(FILA)).toMatchObject({ estado: "AVISO", color: "ROJO", umbral: { valor: "15", unidad: "dias" }, valor: { dias: 8 } });
  });
});

describe("ausencia · umbrales mal formados son un defecto de quien llama", () => {
  it.each([["NaN", Number.NaN], ["Infinity", Number.POSITIVE_INFINITY], ["negativo", -1]])("el umbral %s lanza RangeError", async (_n, malo) => {
    const filaComision = await filaDe({ comisionPctAviso: malo });
    const filaPuntas = await filaDe({ puntasDiferenciaPctAviso: malo });
    expect(() => comision(98n, filaComision)).toThrow(RangeError);
    expect(() => puntas(filaPuntas)).toThrow(RangeError);
  });
  it("un umbral que no es number lanza RangeError", async () => {
    const fila = await filaDe({ comisionPctAviso: "1" });
    expect(() => comision(98n, fila)).toThrow(RangeError);
  });
  it("una fila literal o por spread (sin la marca del lector) lanza TypeError, no se mide", () => {
    expect(() => comision(98n, { ...FILA })).toThrow(TypeError);
    expect(() => puntas({ ...FILA })).toThrow(TypeError);
  });
});
