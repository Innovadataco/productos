// E2' · segunda ronda · #12 (una sola fuente del orden), #3 (la misma tabla de formas al ESCRIBIR) y #6 (la copia sale congelada a fondo). ROJO primero. Datos inventados.
import { describe, expect, it } from "vitest";
import { copiarSenalesDueno, ORDEN_SENALES_DUENO } from "@/operar/guardadas/dto-dueno";
import { ORDEN_SENALES_VIGENTE } from "@/operar/senales/orden-senales";
import { a8Lineas } from "./apoyo/fila-v7.ficticio";

const lineaInformativa = (clave: string, valor: unknown) => ({ clave, estado: "INFORMATIVA", color: "NEUTRO", valor, umbral: null, motivoSinDato: null });
const lineaUmbral = (clave: string, estado: string, valor: unknown, unidad: string) => ({ clave, estado, color: "NEUTRO", valor, umbral: { valor: "15", unidad }, motivoSinDato: null });
const DIVIDENDO_COP = { fechaEx: "2027-06-17", dias: 8, fechaPago: "2027-06-24", valorPorAccion: "420", total: "15540", acciones: "37", antesDeLaEx: "LO_PIERDE_SI_VENDE_ANTES", moneda: "COP", cobra: "CUMPLE" };
const base = (cambios: Record<string, unknown> = {}) => [
  lineaUmbral("dividendo", "SIN_AVISO", cambios.dividendo ?? DIVIDENDO_COP, "dias"),
  lineaUmbral("comision", "SIN_AVISO", cambios.comision ?? { total: "150.0000", pct: "0.31185031", cantidadDesde: { tipo: "NUNCA_BAJA" } }, "%"),
  lineaInformativa("no-perder", { precio: "1303", distanciaPct: "0.230769" }),
  lineaInformativa("ganancia-real", { aplica: false, nota: "NO_APLICA_EN_COMPRA" }),
  lineaInformativa("tendencia", { tendencia: "SUBE", media50: "1300", media200: "1268.29", diferenciaPct: "2.5", volatilidadMensualPct: "6.1" }),
  lineaUmbral("puntas", "SIN_AVISO", { compra: "1295", venta: "1305", diferencia: "10", medio: "1300", diferenciaPct: "0.76923076923076923077", hora: null }, "%"),
];
const origen = (lista: unknown) => ({ lista: a8Lineas(lista as { clave: string }[]), historia: { usados: 3, noVerificados: 1 } }) as never;

describe("#12 · una sola fuente del orden de las señales", () => {
  it("ORDEN_SENALES_DUENO ES el de orden-senales.ts (el mismo objeto), no una copia", () => {
    expect(ORDEN_SENALES_DUENO).toBe(ORDEN_SENALES_VIGENTE);
  });
});

describe("#3 · copiarSenalesDueno aplica la tabla de formas del valor", () => {
  it("CONTROL: un origen válido se copia", () => {
    expect(() => copiarSenalesDueno(origen(base()))).not.toThrow();
  });
  it.each([
    ["una clave de menos (comisión sin `pct`)", { comision: { total: "150.0000" } }],
    ["una clave de otra señal (dividendo con `costoPromedio`)", { dividendo: { ...DIVIDENDO_COP, costoPromedio: "1" } }],
    ["una hoja de tipo equivocado (`dias` en texto)", { dividendo: { ...DIVIDENDO_COP, dias: "8" } }],
    ["una hoja anidada (`total` es un objeto)", { comision: { total: { x: "1" }, pct: "2" } }],
  ])("%s se rechaza con RangeError de mensaje fijo", (_n, cambios) => {
    let error: unknown;
    try {
      copiarSenalesDueno(origen(base(cambios)));
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(RangeError);
    expect((error as RangeError).message).toBe("Señales del dueño: el origen no cumple la forma de E2'.");
  });
});

describe("#6 · la copia sale congelada a fondo", () => {
  const senales = () => copiarSenalesDueno(origen(base()));
  it("el objeto, la lista, cada línea, su valor y la historia están congelados", () => {
    const s = senales();
    expect(Object.isFrozen(s)).toBe(true);
    expect(Object.isFrozen(s.lista)).toBe(true);
    expect(Object.isFrozen(s.historia)).toBe(true);
    for (const l of s.lista) {
      expect(Object.isFrozen(l)).toBe(true);
      if (l.valor !== null) expect(Object.isFrozen(l.valor)).toBe(true);
    }
  });
  it("mutar la copia lanza (módulo ESM, modo estricto)", () => {
    const s = senales() as unknown as { lista: { valor: Record<string, unknown> }[]; historia: { usados: number } };
    expect(() => {
      s.lista[1]!.valor.total = "0";
    }).toThrow(TypeError);
    expect(() => {
      s.historia.usados = 99;
    }).toThrow(TypeError);
    expect(() => s.lista.push({ valor: {} })).toThrow(TypeError);
  });
});
