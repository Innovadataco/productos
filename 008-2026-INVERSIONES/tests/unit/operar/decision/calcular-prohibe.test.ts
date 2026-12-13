// R-S4 · D-039 fase 1 · calcularTodo ya NO mira las reglas del plan: ni las prohibiciones (NO_COMPRAR / NO_VENDER / NO_TOCAR), ni el mínimo por orden, ni la
// condicional que se cumple. Con cualquier regla dura el resultado es exactamente el mismo que sin reglas (no se calculan para esconderlas). Datos inventados (FICT-A, FICTICIA-*), 2027.
import { describe, expect, it } from "vitest";
import { calcularTodo } from "@/operar/decision/calcular";
import { compra, D, entradaCalcular, reglaFicticia, reglasDeLaEntrada, venta } from "./apoyo/calculos.ficticio";

const prohibe = (accion: "NO_COMPRAR" | "NO_VENDER" | "NO_TOCAR" | "NO_ACTUAR", c = {}) =>
  reglaFicticia({ id: `p-${accion}`, instrumentoId: "FICT-A", condicion: "NINGUNA", nivel: null, accion, detalle: `FICTICIA-A: ${accion}`, ...c });
const minimo = reglaFicticia({ id: "m1", instrumentoId: null, condicion: "MONTO_ORDEN_BAJO", nivel: D(4_837_000), accion: "COMPRAR" });
const contraria = reglaFicticia({ id: "c1", instrumentoId: "FICT-A", condicion: "CIERRE_BAJO", nivel: D(1500), accion: "VENDER" });
const venderConLaEntrada = (reglas: ReturnType<typeof reglaFicticia>[]) => calcularTodo(entradaCalcular({ costoDeLotes: D("1000") }, { lado: "VENDER" }, reglas));

describe("calcularTodo · las reglas del plan no mueven ninguna cifra", () => {
  it.each(["NO_COMPRAR", "NO_VENDER", "NO_TOCAR", "NO_ACTUAR"] as const)("%s: la compra sale igual que sin reglas", (accion) => {
    expect(compra({}, [prohibe(accion)])).toEqual(compra({}, []));
  });
  it.each(["NO_COMPRAR", "NO_VENDER", "NO_TOCAR", "NO_ACTUAR"] as const)("%s: la venta sale igual que sin reglas", (accion) => {
    expect(venderConLaEntrada([prohibe(accion)])).toEqual(venderConLaEntrada([]));
  });
  it("el mínimo por orden, la regla contraria y la prohibición juntas tampoco cambian nada, en compra y en venta", () => {
    const todas = [minimo, contraria, prohibe("NO_COMPRAR"), prohibe("NO_VENDER")];
    expect(calcularTodo(entradaCalcular({}, { cantidad: 1000n, precioLimite: D(2000) }, todas))).toEqual(calcularTodo(entradaCalcular({}, { cantidad: 1000n, precioLimite: D(2000) }, [])));
    expect(venderConLaEntrada(todas)).toEqual(venderConLaEntrada([]));
  });
  it("el resultado no trae veredicto, plan ni plazo mínimo, ni el texto de la regla", () => {
    const r = compra({}, [prohibe("NO_COMPRAR"), minimo]);
    expect(Object.keys(r)).not.toEqual(expect.arrayContaining(["veredicto"]));
    for (const clave of ["veredicto", "plan", "plazoMinimo"]) expect(r).not.toHaveProperty(clave);
    expect(JSON.stringify(r)).not.toMatch(/FICTICIA-A: NO_COMPRAR|MENOR_QUE_MINIMO|PLAN_PROHIBE/);
  });
  it("control positivo: la entrada que recibe calcularTodo SÍ trae las reglas (las igualdades de arriba no son vacuas)", () => {
    expect(reglasDeLaEntrada(entradaCalcular({}, {}, [prohibe("NO_COMPRAR")]))).toHaveLength(1);
    expect(reglasDeLaEntrada(entradaCalcular({}, {}, [minimo, contraria, prohibe("NO_COMPRAR"), prohibe("NO_VENDER")]))).toHaveLength(4);
    expect(reglasDeLaEntrada(entradaCalcular({}, {}, []))).toHaveLength(0);
    expect(reglasDeLaEntrada(entradaCalcular({ costoDeLotes: D("1000") }, { lado: "VENDER" }, [prohibe("NO_VENDER")]))).toHaveLength(1);
  });
  it("control positivo: una venta con otro costo de lotes SÍ da otro resultado (la igualdad de arriba no es vacía)", () => {
    expect(venta("61250")).not.toEqual(venta("1000"));
  });
});
