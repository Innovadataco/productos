// E2' · la zona frente a la señal 3: «Para no perder» sale de la SEÑAL 3, no del motor (`vistaDe` arma las señales con el motor, así que allí la coherencia es vacía).
// De dónde sale la referencia del ESCENARIO (hoy, el equilibrio del motor) NO se fija aquí: hallazgo pendiente de VB. Aquí la señal 3 trae un precio distinto del equilibrio del motor. Datos inventados (FICTICIA-*).
import { describe, expect, it } from "vitest";
import { aVistaDecision } from "@/app/operar/decision/vista";
import { compra } from "./apoyo/calculos.ficticio";
import { conSenal, informativa, LISTA_COMPRA, senalesDueno } from "./apoyo/senales.ficticio";

const cifra = (v: ReturnType<typeof aVistaDecision>, clave: string) => v.cifras.find((c) => c.clave === clave)?.texto;
const motor = () => (compra().equilibrio as unknown as { precioEquilibrio: string }).precioEquilibrio;

describe("«Para no perder» y el escenario frente a la señal 3", () => {
  it("el equilibrio del motor es otro que el de la señal (control de la prueba)", () => {
    expect(Number.isFinite(Number(motor()))).toBe(true); // el equilibrio del motor existe (Number(undefined) es NaN y pasaría el control sin decir nada)
    expect(Number(motor())).not.toBe(1303);
  });
  it("la cifra sale de la señal 3", () => {
    const v = aVistaDecision(compra(), senalesDueno(conSenal(LISTA_COMPRA, informativa("no-perder", { precio: "1303", distanciaPct: "0.2307692" }))));
    expect(cifra(v, "no-perder")).toBe("Para no perder: vender sobre $ 1.303 (+0,2 %)");
  });
});
