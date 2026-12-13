// R5 · «Su plan dice»: las reglas de su plan que la orden toca, con las cifras de la orden y la regla citada tal cual está
// en el plan. Sin reglas, lo dice. Barrido de lenguaje con control positivo. Datos inventados.
import { describe, expect, it } from "vitest";
import { suPlanDice, SIN_REGLAS_PLAN } from "@/app/operar/practico/plan";
import { reglasAfectadas } from "@/operar/simulador/reglas";
import { A, D, HOY, ESTADO, operacion, regla, idDe } from "../simulador/apoyo/estado.ficticio";
import { prohibidasEn } from "../informe/lenguaje";

const op = (lado: "COMPRAR" | "VENDER", precio = "4613.27", cantidad = 100n) => operacion(A, lado, cantidad, precio);
const afectadas = (reglas: ReturnType<typeof regla>[], o = op("VENDER")) => reglasAfectadas(reglas, o, o.precioLimite.mul(o.cantidad.toString()), HOY);

describe("suPlanDice", () => {
  it("sin reglas que la orden toque, lo dice y no inventa nada", () => {
    const b = suPlanDice([], op("VENDER"), "FICTICIA-A");
    expect(b).toEqual({ titulo: "Su plan dice", lineas: [SIN_REGLAS_PLAN] });
    expect(SIN_REGLAS_PLAN).toBe("La orden no toca ninguna regla de su plan que rija hoy.");
  });

  it("monto por orden bajo: dice el valor de la orden y el mínimo del plan, y cita la regla", () => {
    const r = regla({ id: "m", condicion: "MONTO_ORDEN_BAJO", nivel: D("500000"), accion: "NO_ACTUAR" });
    const b = suPlanDice(afectadas([r], op("COMPRAR")), op("COMPRAR"), "FICTICIA-A");
    expect(b.lineas).toEqual(["Esta orden ($ 461.327) es menor que el mínimo por orden de su plan ($ 500.000). Su regla de portafolio dice: no actuar si el monto por orden es menor que $ 500.000."]);
  });

  it("el mínimo por orden no toca una VENTA: «Su plan dice» no lo cita", () => {
    const r = regla({ id: "m", condicion: "MONTO_ORDEN_BAJO", nivel: D("500000"), accion: "NO_ACTUAR" });
    expect(suPlanDice(afectadas([r]), op("VENDER"), "FICTICIA-A").lineas).toEqual([SIN_REGLAS_PLAN]);
  });

  it("precio del lado del nivel: dice dónde queda el precio límite frente al nivel y cita la regla", () => {
    const r = regla({ id: "n", instrumentoId: idDe(A), condicion: "CIERRE_SOBRE", nivel: D("4600.13"), accion: "VENDER", cantidad: 41n });
    const b = suPlanDice(afectadas([r]), op("VENDER"), "FICTICIA-A");
    expect(b.lineas).toEqual(["El precio límite de esta orden ($ 4.613,27) queda por encima del nivel de su regla ($ 4.600,13). Su regla de FICTICIA-A dice: vender 41 si el cierre queda por encima de $ 4.600,13."]);
  });

  it("precio justo en el nivel", () => {
    const r = regla({ id: "n", instrumentoId: idDe(A), condicion: "CIERRE_BAJO", nivel: D("4613.27"), accion: "VENDER", cantidad: 41n });
    expect(suPlanDice(afectadas([r]), op("VENDER"), "FICTICIA-A").lineas[0]).toMatch(/^El precio límite de esta orden \(\$ 4\.613,27\) queda en el nivel de su regla \(\$ 4\.613,27\)\./);
  });

  it("otra acción: solo cita la regla tal cual está en el plan", () => {
    const r = regla({ id: "o", instrumentoId: idDe(A), condicion: "NINGUNA", accion: "NO_ACTUAR" });
    expect(suPlanDice(afectadas([r]), op("VENDER"), "FICTICIA-A").lineas).toEqual(["Su plan para esta especie dice: no actuar."]);
  });

  it("una regla con varias afectaciones da una línea por cada una; varias reglas, en el orden del plan", () => {
    const a = regla({ id: "a", instrumentoId: idDe(A), condicion: "CIERRE_SOBRE", nivel: D("4600.13"), accion: "COMPRAR", cantidad: 5n });
    const m = regla({ id: "m", condicion: "MONTO_ORDEN_BAJO", nivel: D("500000"), accion: "NO_ACTUAR" });
    const b = suPlanDice(afectadas([a, m], op("COMPRAR")), op("COMPRAR"), "FICTICIA-A");
    expect(b.lineas).toHaveLength(2);
    expect(b.lineas[0]).toMatch(/^El precio límite/);
    expect(b.lineas[1]).toMatch(/^Esta orden/);
  });

  it("lo que el dueño escribió en una regla LIBRE sale citado en una línea", () => {
    const r = regla({ id: "l", instrumentoId: idDe(A), condicion: "LIBRE", accion: "NO_ACTUAR", detalle: "esperar\nel informe" });
    const [linea] = suPlanDice(afectadas([r]), op("VENDER"), "FICTICIA-A").lineas;
    expect(linea).toContain("«esperar el informe»");
    expect(linea).not.toContain("\n");
  });

  it("no lleva ids de la regla ni de la especie", () => {
    const r = regla({ id: "regla-interna-123", instrumentoId: idDe(A), condicion: "CIERRE_SOBRE", nivel: D("4600.13"), accion: "VENDER", cantidad: 41n });
    expect(JSON.stringify(suPlanDice(afectadas([r]), op("VENDER"), "FICTICIA-A"))).not.toMatch(/regla-interna|id-ficticia/);
  });

  it("candado de lenguaje sobre los textos propios (con control positivo)", () => {
    const reglas = [
      regla({ id: "m", condicion: "MONTO_ORDEN_BAJO", nivel: D("500000") }),
      regla({ id: "s", instrumentoId: idDe(A), condicion: "CIERRE_SOBRE", nivel: D("4600.13"), accion: "VENDER", cantidad: 41n }),
      regla({ id: "b", instrumentoId: idDe(A), condicion: "CIERRE_BAJO", nivel: D("4613.27"), accion: "COMPRAR" }),
    ];
    const todo = (["COMPRAR", "VENDER"] as const).flatMap((lado) => suPlanDice(afectadas(reglas, op(lado)), op(lado), "FICTICIA-A").lineas);
    expect(todo.length).toBeGreaterThan(3);
    expect(prohibidasEn([...todo, SIN_REGLAS_PLAN].join(" "))).toEqual([]);
    expect(prohibidasEn("Venda esta orden")).not.toEqual([]);
  });
});
void ESTADO;
