// E3' T5a · parte 2 · (c) la regla de `cantidadDesde.cantidad` es UNA: la del guardado (formas-valor.ts, ENTERO_CANTIDAD_DESDE) y no más laxa que la de la vista. ROJO primero.
// Entero positivo, sin ceros a la izquierda, de 1 a 15 cifras. Lo demás da FORMA en la lectura y RangeError en la copia. Cada negativo va con su control positivo. Datos inventados.
import { describe, expect, it } from "vitest";
import { copiarSenalesDueno } from "@/operar/guardadas/dto-dueno";
import { ErrorFilaSimulacion } from "@/operar/guardadas/fila";
import { ENTERO_CANTIDAD_DESDE, valorCumpleForma } from "@/operar/guardadas/formas-valor";
import { leerFilaGuardada } from "@/operar/guardadas/senales-guardadas";
import { CIFRAS_CANTIDAD_DESDE } from "@/operar/senales/comision";
import { filaV6, LISTA_V6_FICTICIA } from "./apoyo/fila-v6.ficticio";
import { a7Lineas } from "./apoyo/fila-v7.ficticio";

const conColor = (l: { readonly estado: string }) => ({ ...l, color: l.estado === "AVISO" ? "ROJO" : "NEUTRO" });
const listaCon = (cantidadDesde: unknown) => LISTA_V6_FICTICIA.map((l) => (l.clave === "comision" ? { ...l, valor: { total: "330.0000", pct: "0.3000", cantidadDesde } } : l));
const origen = (cantidadDesde: unknown) => ({ lista: a7Lineas(listaCon(cantidadDesde)).map((l) => conColor(l as { estado: string })), historia: { usados: 3, noVerificados: 1 } }) as never;
function falloDeLectura(cantidadDesde: unknown): string {
  try {
    leerFilaGuardada(filaV6({ lista: listaCon(cantidadDesde) }));
    return "NO_LANZA";
  } catch (e) {
    return e instanceof ErrorFilaSimulacion ? `${e.code}:${e.campo}` : `OTRO:${String(e)}`;
  }
}
const QUINCE = "9".repeat(15);
const MALAS = ["9".repeat(16), "0", "0012", "-5", "+5", "1e5", "", "abc", " 5", "5 ", "5.0", "٣"];

describe("cantidadDesde.cantidad · la misma regla al escribir y al leer", () => {
  it("control positivo: 1, 15 cifras, un número corriente y NUNCA_BAJA pasan en la lectura y en la copia", () => {
    for (const cantidad of ["1", "1200", QUINCE, "100000000000000"]) {
      expect(falloDeLectura({ tipo: "DESDE", cantidad }), cantidad).toBe("NO_LANZA");
      expect(() => copiarSenalesDueno(origen({ tipo: "DESDE", cantidad })), cantidad).not.toThrow();
    }
    expect(falloDeLectura({ tipo: "NUNCA_BAJA" })).toBe("NO_LANZA");
    expect(() => copiarSenalesDueno(origen({ tipo: "NUNCA_BAJA" }))).not.toThrow();
  });
  it("16 cifras, «0», «0012», «-5», «+5», «1e5», «», «abc» y otros: la lectura da FORMA y la copia lanza RangeError", () => {
    for (const cantidad of MALAS) {
      expect(falloDeLectura({ tipo: "DESDE", cantidad }), JSON.stringify(cantidad)).toBe("FORMA:resultado.senales");
      expect(() => copiarSenalesDueno(origen({ tipo: "DESDE", cantidad })), JSON.stringify(cantidad)).toThrow(RangeError);
    }
  });
  it("un `tipo` heredado del prototipo no cuenta: la forma pide la clave propia (security, `Object.hasOwn`)", () => {
    const heredado = Object.assign(Object.create({ tipo: "DESDE" }) as object, { cantidad: "5", otra: "x" });
    const propio = { tipo: "DESDE", cantidad: "5" };
    const valor = (cantidadDesde: unknown) => ({ total: "330.0000", pct: "0.3000", cantidadDesde });
    expect(valorCumpleForma("comision", valor(propio), true)).toBe(true);
    expect(valorCumpleForma("comision", valor(heredado), true)).toBe(false);
  });
  it("la constante compartida es la regla exacta y el tope de cifras es el que usa el dominio", () => {
    expect(ENTERO_CANTIDAD_DESDE.source).toBe("^[1-9]\\d{0,14}$");
    expect(ENTERO_CANTIDAD_DESDE.test(QUINCE)).toBe(true);
    expect(ENTERO_CANTIDAD_DESDE.test(`${QUINCE}9`)).toBe(false);
    expect(CIFRAS_CANTIDAD_DESDE).toBe(QUINCE.length);
  });
});
