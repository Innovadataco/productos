// D-039 fase 1 · las reglas duras del plan (NO_COMPRAR, NO_VENDER, NO_TOCAR, mínimo por orden) ya no entran al cálculo del dueño:
// ni la vista ni las líneas a la vista dependen de ellas. El caso inverso (la familia ve sus reglas) lo cubren las pruebas de la práctica.
// Datos inventados (FICT-A, FICTICIA-*), 2027.
import { describe, expect, it } from "vitest";
import { calcularTodo } from "@/operar/decision/calcular";
import { compra, D, entradaCalcular, reglaFicticia, reglasDeLaEntrada, venta } from "./apoyo/calculos.ficticio";
import { vistaDe } from "./apoyo/senales-del-motor.ficticio";

const prohibe = (accion: "NO_COMPRAR" | "NO_VENDER" | "NO_TOCAR", detalle: string) =>
  reglaFicticia({ id: `p-${accion}`, instrumentoId: "FICT-A", condicion: "NINGUNA", nivel: null, accion, detalle });
const minimo = reglaFicticia({ id: "m1", instrumentoId: null, condicion: "MONTO_ORDEN_BAJO", nivel: D(987654321), accion: "COMPRAR" });

describe("la vista del dueño ignora las reglas duras del plan", () => {
  const reglas = [prohibe("NO_COMPRAR", "FICTICIA-A: no comprar más"), prohibe("NO_VENDER", "FICTICIA-A: mantener"), prohibe("NO_TOCAR", "FICTICIA-A: no tocar"), minimo];
  it("una compra con todas las reglas duras da la misma vista que sin reglas, sin citar su texto", () => {
    const con = vistaDe(compra({}, reglas));
    expect(con).toEqual(vistaDe(compra({}, [])));
    const t = JSON.stringify(con);
    expect(t).not.toMatch(/FICTICIA-A|Fuera de regla|En regla|987\.654\.321|Mínimo por orden/);
  });
  it("una venta con todas las reglas duras da la misma vista que sin reglas", () => {
    const conReglas = calcularTodo(entradaCalcular({ costoDeLotes: D("1000") }, { lado: "VENDER" }, reglas));
    expect(vistaDe(conReglas)).toEqual(vistaDe(venta("1000")));
    const t = JSON.stringify(vistaDe(conReglas));
    expect(t).not.toMatch(/FICTICIA-A|no aplica a ventas|Mínimo por orden|comprar ni vender/);
  });
  it("control positivo: la entrada que recibe calcularTodo SÍ trae las 4 reglas duras (la igualdad con «sin reglas» no es vacua)", () => {
    expect(reglasDeLaEntrada(entradaCalcular({}, {}, reglas))).toHaveLength(4);
    expect(reglasDeLaEntrada(entradaCalcular({ costoDeLotes: D("1000") }, { lado: "VENDER" }, reglas))).toHaveLength(4);
    expect(reglasDeLaEntrada(entradaCalcular({}, {}, []))).toHaveLength(0);
  });
  it("control positivo: la vista sí dice lo suyo (las líneas a la vista existen)", () => {
    expect(vistaDe(compra({}, reglas)).cifras.map((c) => c.clave)).toEqual(["paga", "desglose", "no-perder", "escenario"]);
  });
  it("la vista no trae umbral ni plazo mínimo de ninguna clase", () => {
    expect(JSON.stringify(vistaDe(compra()))).not.toMatch(/umbral|Plazo mínimo|no venda antes/i);
  });
});
