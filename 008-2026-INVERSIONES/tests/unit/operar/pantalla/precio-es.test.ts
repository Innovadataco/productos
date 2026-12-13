// PUNTA-REV security B2 · UNA sola lectura del precio opcional del simulador: la usan el precio actual y los precios de la punta (antes cada uno
// tenía su copia). Vacío es null; escrito, un precio mayor que cero, de hasta dos decimales y hasta un millón; si no se lee, undefined.
import { describe, expect, it } from "vitest";
import { PRECIO_ACTUAL_MAX, leerPedidoSimulacion } from "@/operar/pantalla/entrada";
import { PUNTA_MAX } from "@/operar/pantalla/punta";
import { PRECIO_MAX, precioOpcionalEs } from "@/operar/pantalla/precio-es";
import { A, idDe } from "../simulador/apoyo/estado.ficticio";

describe("precioOpcionalEs", () => {
  it("vacío o solo espacios es null (no se escribió)", () => {
    expect(precioOpcionalEs("")).toBeNull();
    expect(precioOpcionalEs("   ")).toBeNull();
  });
  it("lee como en la ficha, con los espacios de los lados recortados", () => {
    expect(precioOpcionalEs(" 4.613,27 ")?.toFixed()).toBe("4613.27");
    expect(precioOpcionalEs("999.999,99")?.toFixed()).toBe("999999.99");
    expect(precioOpcionalEs("0,01")?.toFixed()).toBe("0.01");
  });
  it.each(["abc", "0", "0,00", "-5", "1.000.000,01", "1.000.001", "1,005", "1e3", "9".repeat(33), "１２３"])("%j no se lee (undefined)", (v) => {
    expect(precioOpcionalEs(v)).toBeUndefined();
  });
  it.each([undefined, null, 5, {}, []])("lo que no es texto (%j) no se lee", (v) => {
    expect(precioOpcionalEs(v)).toBeUndefined();
  });
  it("el tope es el mismo del precio actual y de la punta: un millón", () => {
    expect(PRECIO_MAX.eq(1_000_000)).toBe(true);
    expect(PRECIO_ACTUAL_MAX.eq(PRECIO_MAX)).toBe(true);
    expect(PUNTA_MAX.eq(PRECIO_MAX)).toBe(true);
  });
  it("el precio actual sigue leyendo con «$» (la restricción de B3 es solo de la punta)", () => {
    const r = leerPedidoSimulacion({ instrumentoId: idDe(A), lado: "COMPRAR", cantidad: "3", precioLimite: "4.613,27", comisionista: "TRII", saldoComisionista: "", precioActual: "$ 4.700" });
    expect(r?.ok && r.valor.precioActual?.toFixed()).toBe("4700");
  });
});
