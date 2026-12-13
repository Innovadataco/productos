// E3' T3 · GATE #3 · sin fila de umbrales, las señales 1, 2 y 7 salen SIN_DATO «SIN_UMBRALES» con umbral null, y ese motivo GANA sobre los demás motivos de la señal.
// Con la v1 que da el doble del lector, las mismas entradas avisan. Rojo primero. Datos FICTICIOS.
import { describe, expect, it } from "vitest";
import { proximos, proximosEnUsd, type DecretoVigente } from "@/datos-oficiales/decretos/proximos";
import { leerPunta } from "@/operar/pantalla/punta";
import { senalComision } from "@/operar/senales/comision";
import { senalDividendo, type EntradaDividendoSenal } from "@/operar/senales/dividendo";
import { senalPuntas } from "@/operar/senales/puntas";
import type { CalendarioBvc } from "@/precios/negociacion";
import { filaDelLector } from "./apoyo/lector-umbrales.ficticio";
import { D, tarifaTrii } from "./apoyo/tarifas.ficticio";

const SIN_UMBRALES = { clave: expect.any(String), estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: null, motivoSinDato: "SIN_UMBRALES" };
const dia = (iso: string): Date => new Date(`${iso}T00:00:00Z`);
const HOY = dia("2026-12-07");
const CAL: CalendarioBvc = { noHabiles: new Set<string>(), aniosCubiertos: new Set([2026]) };
const decreto = (c: Partial<DecretoVigente> = {}): DecretoVigente => ({
  id: "dec-1", instrumentoId: "ins-a", nemotecnico: "FICTA", tipo: "ORDINARIO", cuota: 1, moneda: "COP", valorPorAccion: D("2.613719"),
  fechaAnuncio: dia("2026-11-17"), fechaEx: dia("2026-12-15"), fechaPago: dia("2026-12-23"), referenciaOficial: "sfc:FICT-1", version: 1, vigente: true, anulada: false, ...c,
});
const escision = decreto({ id: "esc", tipo: "FRACCION_ESCISION", valorPorAccion: D("0.37") });
const dividendo = (decretos: DecretoVigente[], umbrales: EntradaDividendoSenal["umbrales"]) =>
  senalDividendo({ proximos: proximos(decretos, new Map(), HOY), proximosUsd: proximosEnUsd(decretos, new Map(), HOY), especie: "FICTA", lado: "COMPRA", cantidad: 100n, hoy: HOY, tenenciaActual: 500n, calendario: CAL, umbrales });
const comision = (tarifas: Parameters<typeof senalComision>[0]["tarifas"], umbrales: Parameters<typeof senalComision>[0]["umbrales"]) =>
  senalComision({ lado: "COMPRA", cantidad: 98n, precio: D("15100"), tarifas, umbrales });

describe("señal 1 · sin fila: SIN_UMBRALES gana", () => {
  it.each([
    ["hay decreto en efectivo", [decreto()]],
    ["no hay decreto (SIN_DECRETO)", []],
    ["la próxima ex solo trae escisión (PROXIMA_EX_SIN_EFECTIVO)", [escision]],
  ])("%s", (_n, decretos) => {
    expect(dividendo(decretos, null)).toEqual({ ...SIN_UMBRALES, clave: "dividendo" });
  });
  it("CONTROL · con la v1 del lector, avisa a 8 días y los otros motivos conservan su umbral", async () => {
    const fila = await filaDelLector();
    expect(dividendo([decreto()], fila)).toMatchObject({ estado: "AVISO", color: "ROJO", umbral: { valor: "15", unidad: "dias" } });
    expect(dividendo([], fila)).toMatchObject({ estado: "SIN_DATO", motivoSinDato: "SIN_DECRETO", umbral: { valor: "15" } });
  });
  it("un defecto de quien llama sigue siendo RangeError, también sin fila", () => {
    expect(() => senalDividendo({ proximos: [], especie: "FICTA", lado: "COMPRA", cantidad: 0n, hoy: HOY, tenenciaActual: 0n, calendario: CAL, umbrales: null })).toThrow(RangeError);
  });
});

describe("señal 2 · sin fila: SIN_UMBRALES gana", () => {
  it("con tarifa (antes INFORMATIVA)", () => {
    expect(comision({ COMPRA: tarifaTrii() }, null)).toEqual({ ...SIN_UMBRALES, clave: "comision" });
  });
  it("sin tarifa (antes SIN_DATO «TARIFA»)", () => {
    expect(comision({}, null)).toEqual({ ...SIN_UMBRALES, clave: "comision" });
  });
  it("CONTROL · con la v1 del lector, 98 acciones avisan y sin tarifa sigue TARIFA", async () => {
    const fila = await filaDelLector();
    expect(comision({ COMPRA: tarifaTrii() }, fila)).toMatchObject({ estado: "AVISO", color: "ROJO", umbral: { valor: "1", unidad: "%" } });
    expect(comision({}, fila)).toMatchObject({ estado: "SIN_DATO", motivoSinDato: "TARIFA" });
  });
  it("un defecto de quien llama sigue siendo RangeError, también sin fila", () => {
    expect(() => senalComision({ lado: "COMPRA", cantidad: 0n, precio: D("15100"), tarifas: { COMPRA: tarifaTrii() }, umbrales: null })).toThrow(RangeError);
  });
});

describe("señal 7 · sin fila: SIN_UMBRALES gana", () => {
  it.each([
    ["puntas válidas (antes INFORMATIVA)", leerPunta("15120", "15520", "10:35")],
    ["sin puntas (PUNTAS_NO_ESCRITAS)", null],
    ["FALTA_UNA", leerPunta("1000", "", "")],
    ["NO_VALIDA", leerPunta("abc", "1000", "")],
    ["COMPRA_MAYOR_QUE_VENTA", leerPunta("1100", "1000", "")],
    ["HORA_NO_VALIDA", leerPunta("1000", "1010", "25:99")],
  ])("%s", (_n, punta) => {
    expect(senalPuntas({ punta, cantidad: 100n, umbrales: null })).toEqual({ ...SIN_UMBRALES, clave: "puntas" });
  });
  it("CONTROL · con la v1 del lector, 2,6 % avisa y el libro cruzado conserva su motivo", async () => {
    const fila = await filaDelLector();
    expect(senalPuntas({ punta: leerPunta("15120", "15520", "10:35"), cantidad: 100n, umbrales: fila })).toMatchObject({ estado: "AVISO", color: "ROJO", umbral: { valor: "2", unidad: "%" } });
    expect(senalPuntas({ punta: leerPunta("1100", "1000", ""), cantidad: 100n, umbrales: fila })).toMatchObject({ estado: "SIN_DATO", motivoSinDato: "COMPRA_MAYOR_QUE_VENTA" });
  });
});

describe("sin fila: el defecto de quien llama lanza ANTES de dar SIN_UMBRALES (las 3 señales, en el mismo orden)", () => {
  it("dividendo y comisión con cantidad 0 lanzan RangeError", () => {
    expect(() => senalDividendo({ proximos: [], especie: "FICTA", lado: "COMPRA", cantidad: 0n, hoy: HOY, tenenciaActual: 0n, calendario: CAL, umbrales: null })).toThrow(RangeError);
    expect(() => senalComision({ lado: "COMPRA", cantidad: 0n, precio: D("15100"), tarifas: {}, umbrales: null })).toThrow(RangeError);
  });
  it.each([["negativa", -1n], ["de 21 cifras", 10n ** 20n]])("puntas con cantidad %s lanza RangeError, con o sin puntas escritas", (_n, cantidad) => {
    expect(() => senalPuntas({ punta: leerPunta("15120", "15520", "10:35"), cantidad, umbrales: null })).toThrow(RangeError);
    expect(() => senalPuntas({ punta: null, cantidad, umbrales: null })).toThrow(RangeError);
  });
  it("CONTROL · puntas con una cantidad válida sigue dando SIN_UMBRALES", () => {
    expect(senalPuntas({ punta: null, cantidad: 1n, umbrales: null })).toMatchObject({ estado: "SIN_DATO", motivoSinDato: "SIN_UMBRALES" });
  });
});
