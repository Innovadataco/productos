// Señal 7 · diferencia entre puntas (D-039 §1). Rojo primero. Datos FICTICIOS.
import { describe, expect, it } from "vitest";
import { leerPunta } from "@/operar/pantalla/punta";
import { senalPuntas } from "@/operar/senales/puntas";
import { D } from "./apoyo/tarifas.ficticio";
import { filaDe } from "./apoyo/umbrales.ficticio";

const UMBRAL = D("2");
// E3' T3 (A6): la fila sale del lector (doble), así que `conPunta` es asíncrona.
const conPunta = async (compra: string, venta: string, hora = "10:35", cantidad = 100n, umbral = UMBRAL) =>
  senalPuntas({ punta: leerPunta(compra, venta, hora), cantidad, umbrales: await filaDe({ puntasDiferenciaPctAviso: umbral.toNumber() }) });

describe("señal 7 · puntas · el borde estricto", () => {
  it("2,00 % exacto no avisa", async () => {
    const s = await conPunta("990", "1010");
    expect(s.estado).toBe("SIN_AVISO");
    expect(s.color).toBe("NEUTRO");
    expect(s.umbral).toEqual({ clave: "puntas", valor: "2", unidad: "%" });
  });
  it("2,01 % avisa, en rojo", async () => {
    const s = await conPunta("989,95", "1010,05");
    expect(s.estado).toBe("AVISO");
    expect(s.color).toBe("ROJO");
    expect(D(s.valor!.diferenciaPct).toDecimalPlaces(2).toString()).toBe("2.01");
  });
  it("la cuenta del boceto: 400 sobre el medio de 15.320 es 2,6 %", async () => {
    const s = await conPunta("15120", "15520");
    expect(s.estado).toBe("AVISO");
    expect(D(s.valor!.diferenciaPct).toDecimalPlaces(1).toString()).toBe("2.6");
    expect(s.valor).toMatchObject({ compra: "15120", venta: "15520", diferencia: "400", medio: "15320" });
  });
  it("compra igual a venta: 0 %, sin aviso", async () => {
    expect((await conPunta("1000", "1000")).estado).toBe("SIN_AVISO");
  });
  it("cantidad 0 sigue dando la señal", async () => {
    expect((await conPunta("15120", "15520", "10:35", 0n)).estado).toBe("AVISO");
  });
  it("sin hora la punta vale igual", async () => {
    expect(senalPuntas({ punta: leerPunta("15120", "15520", ""), cantidad: 10n, umbrales: await filaDe() }).estado).toBe("AVISO");
  });
  it("umbral muy fino: sobre 0,0001 % cualquier diferencia avisa", async () => {
    expect((await conPunta("1.000", "1.000,01", "10:35", 1n, D("0.0001"))).estado).toBe("AVISO");
  });
});

describe("señal 7 · puntas · sin dato", () => {
  it("sin puntas escritas (null): SIN_DATO, PUNTAS_NO_ESCRITAS, con el umbral a la vista", async () => {
    const s = senalPuntas({ punta: null, cantidad: 1n, umbrales: await filaDe() });
    expect(s).toMatchObject({ estado: "SIN_DATO", valor: null, color: "NEUTRO", motivoSinDato: "PUNTAS_NO_ESCRITAS", umbral: { valor: "2", unidad: "%" } });
  });
  it("punta ausente (undefined) es igual que null", async () => {
    expect(senalPuntas({ cantidad: 1n, umbrales: await filaDe() }).motivoSinDato).toBe("PUNTAS_NO_ESCRITAS");
  });
  it.each([
    ["FALTA_UNA", leerPunta("1000", "", "")],
    ["NO_VALIDA", leerPunta("abc", "1000", "")],
    ["COMPRA_MAYOR_QUE_VENTA", leerPunta("1100", "1000", "")],
    ["HORA_NO_VALIDA", leerPunta("1000", "1010", "25:99")],
  ])("punta ignorada por %s: SIN_DATO con ese motivo", async (motivo, lectura) => {
    expect(lectura?.estado).toBe("IGNORADA");
    const s = senalPuntas({ punta: lectura, cantidad: 1n, umbrales: await filaDe() });
    expect(s).toMatchObject({ estado: "SIN_DATO", valor: null, motivoSinDato: motivo });
  });
  it("umbral inválido lanza", async () => {
    await expect(conPunta("990", "1010", "", 1n, D("-1"))).rejects.toThrow(RangeError);
    const fila = await filaDe({ puntasDiferenciaPctAviso: Number.NaN });
    expect(() => senalPuntas({ punta: null, cantidad: 1n, umbrales: fila })).toThrow(RangeError);
  });
});
