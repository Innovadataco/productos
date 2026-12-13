// E2' · D10 (a) · en COMPRA, la línea de probabilidad (el escenario) sale solo si la señal 3 es INFORMATIVA y su precio es IGUAL, numéricamente (Decimal), al precio de referencia del motor
// (`eq.precioEquilibrio`). Si no, sale el «sin dato» de siempre, sin palabras nuevas. La venta no cambia (su referencia es lo que recibe hoy). Datos inventados (FICTICIA-*).
import { describe, expect, it } from "vitest";
import { aVistaDecision } from "@/app/operar/decision/vista";
import { compra, venta } from "./apoyo/calculos.ficticio";
import { conSenal, informativa, LISTA_COMPRA, LISTA_VENTA, senalesDueno, sinDato } from "./apoyo/senales.ficticio";

const motor = (): string => String((compra().equilibrio as unknown as { precioEquilibrio: string }).precioEquilibrio);
const escenario = (v: ReturnType<typeof aVistaDecision>) => v.cifras.find((c) => c.clave === "escenario")!.texto;
const conPrecio = (precio: string) => senalesDueno(conSenal(LISTA_COMPRA, informativa("no-perder", { precio, distanciaPct: "0.5" })));
const SIN_DATO = "Con la historia, a 3 meses: sin dato";

describe("D10 (a) · la línea de probabilidad en compra", () => {
  it("control: el motor trae un equilibrio finito (si no, las igualdades de abajo no dicen nada)", () => {
    expect(Number.isFinite(Number(motor()))).toBe(true);
  });
  it("señal 3 INFORMATIVA con el mismo precio que el motor: la línea sale, con el precio del motor", () => {
    expect(escenario(aVistaDecision(compra(), conPrecio(motor())))).toMatch(/^Con la historia: .* de estar sobre \$ 1\.310 en 3 meses$/);
  });
  it("la igualdad es numérica, no de texto: «1310.0000» es igual a «1310»", () => {
    expect(escenario(aVistaDecision(compra(), conPrecio(`${motor()}.0000`)))).toMatch(/de estar sobre \$ 1\.310 en 3 meses$/);
  });
  it.each(["abc", "", "1e", "NaN", "Infinity"])("señal 3 con un precio que no es número (%j): «sin dato» y no lanza", (precio) => {
    expect(() => aVistaDecision(compra(), conPrecio(precio))).not.toThrow();
    expect(escenario(aVistaDecision(compra(), conPrecio(precio)))).toBe(SIN_DATO);
  });
  it("señal 3 SIN_DATO: «sin dato»", () => {
    expect(escenario(aVistaDecision(compra(), senalesDueno(conSenal(LISTA_COMPRA, sinDato("no-perder", "AJUSTE_NO_CIERRA")))))).toBe(SIN_DATO);
  });
  it("señales degradadas (null): «sin dato»", () => {
    expect(escenario(aVistaDecision(compra(), null))).toBe(SIN_DATO);
  });
  it("motor distinto de la señal 3 (1.303 contra 1.310): «sin dato», no dos números distintos", () => {
    const v = aVistaDecision(compra(), senalesDueno(LISTA_COMPRA)); // noPerder() trae 1303
    expect(escenario(v)).toBe(SIN_DATO);
    expect(v.cifras.find((c) => c.clave === "no-perder")!.texto).toBe("Para no perder: vender sobre $ 1.303 (+0,2 %)");
  });
  it("la VENTA no cambia: su escenario sigue saliendo con lo que recibe hoy, aunque la señal 3 no coincida con el motor", () => {
    expect(escenario(aVistaDecision(venta(), senalesDueno(LISTA_VENTA)))).toMatch(/^Si espera 3 meses: .* de recibir más que hoy \(\$ [\d.,]+\)$/);
  });
});
