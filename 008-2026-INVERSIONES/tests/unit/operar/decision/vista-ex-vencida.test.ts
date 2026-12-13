// 18b · la pantalla de la decisión con la ex vencida y el pago pendiente: quien tenía las acciones a tiempo cobra aunque venda.
// Ni «pierde», ni ESPERAR por la fecha ex, ni el rótulo de la caída en la ex. Datos inventados (FICTICIA-*, 2027): ex el 2-jun, pago el 16-jun, hoy el 9-jun.
import { describe, expect, it } from "vitest";
import { aVistaDecision } from "@/app/operar/decision/vista";
import { pagosPendientes, proximos } from "@/datos-oficiales/decretos/proximos";
import { calcularTodo, type EntradaCalcular } from "@/operar/decision/calcular";
import type { MovimientoTenencia } from "@/plan/tenencia";
import { D, decreto, dia, entradaCalcular, HOY } from "./apoyo/calculos.ficticio";

const mov = (fecha: string, cantidad: bigint): MovimientoTenencia => ({ fecha: dia(fecha), cantidad });
const pendientesDe = (movs: MovimientoTenencia[]) => pagosPendientes([decreto({ fechaEx: dia("2027-06-02"), fechaPago: dia("2027-06-16") })], new Map([["ins-a", movs]]), HOY);
/** Una venta bajo el equilibrio (costo de los lotes alto), con el por cobrar de la ex vencida. */
const venta = (movs: MovimientoTenencia[], c: Partial<EntradaCalcular> = {}): EntradaCalcular => ({
  ...entradaCalcular({ proximos: [], costoDeLotes: D("90000") }, { lado: "VENDER" }, []),
  pagosPendientes: pendientesDe(movs), movimientos: movs, ...c,
});
const textos = (e: EntradaCalcular): string => {
  const v = aVistaDecision(calcularTodo(e), null);
  return (v.secciones.find((s) => s.clave === "dividendo")?.filas ?? []).map((f) => `${f.rotulo ?? ""} ${f.texto}`).join(" | ");
};
const NO_PERDIDA = /Pierde|deja de cobrar|dejar de cobrar|no cobra al vender|Podría perder|precio suele bajar/i;

describe("pantalla · la ex vencida con el pago pendiente", () => {
  it("CUMPLE: «Dividendo por cobrar: $ X brutos el <pago>; lo recibe aun si vende», sin rótulo de pérdida ni de la caída", () => {
    const t = textos(venta([mov("2027-05-20", 100n)]));
    expect(t).toContain("Dividendo por cobrar: $ 250 brutos el 16-jun-2027; lo recibe aun si vende");
    expect(t).not.toMatch(NO_PERDIDA);
  });

  it("CUMPLE no empuja ninguna espera por la fecha ex: el resultado ya no trae veredicto y la vista no dice ESPERAR", () => {
    const r = calcularTodo(venta([mov("2027-05-20", 100n)]));
    expect(r).not.toHaveProperty("veredicto");
    expect(textos(venta([mov("2027-05-20", 100n)]))).not.toMatch(/ESPERAR|hasta la fecha ex/);
  });

  it("POR_VERIFICAR: lo dice, sin afirmar que lo cobra", () => {
    const t = textos(venta([mov("2027-06-02", 100n)]));
    expect(t).toContain("Dividendo de $ 250 brutos el 16-jun-2027: por verificar si lo cobra (lotes comprados cerca de la ex)");
    expect(t).not.toContain("lo recibe aun si vende");
    expect(t).not.toMatch(NO_PERDIDA);
  });

  it("parte a tiempo y parte cerca de la ex: lo seguro por cobrar y lo dudoso aparte", () => {
    const t = textos(venta([mov("2027-05-20", 100n), mov("2027-06-02", 40n)]));
    expect(t).toContain("Dividendo por cobrar: $ 250 brutos el 16-jun-2027; lo recibe aun si vende");
    expect(t).toMatch(/\$ 100 brutos más, por verificar/);
  });

  it("NO_CUMPLE: no aparece ni como por cobrar ni como pérdida", () => {
    const t = textos(venta([mov("2027-06-04", 100n)]));
    expect(t).not.toContain("por cobrar");
    expect(t).not.toContain("por verificar si lo cobra");
    expect(t).not.toMatch(NO_PERDIDA);
  });

  it("una compra no trae el por cobrar", () => {
    const movs = [mov("2027-05-20", 100n)];
    const e: EntradaCalcular = { ...entradaCalcular({ proximos: [] }, { lado: "COMPRAR" }, []), pagosPendientes: pendientesDe(movs), movimientos: movs };
    expect(calcularTodo(e)).not.toHaveProperty("dividendoPorCobrar");
    expect(textos(e)).not.toContain("por cobrar");
  });

  it("la ex que todavía no pasó: todo igual que sin el por cobrar (ni una fila de más)", () => {
    const movs = [mov("2027-05-20", 100n)];
    const futuro = proximos([decreto({ fechaEx: dia("2027-06-16"), fechaPago: dia("2027-06-23") })], new Map([["ins-a", movs]]), HOY);
    const con = venta(movs, { proximos: futuro, pagosPendientes: [] });
    const { pagosPendientes: _p, movimientos: _m, ...sin } = con;
    expect(aVistaDecision(calcularTodo(con), null)).toEqual(aVistaDecision(calcularTodo(sin), null));
    expect(textos(con)).not.toContain("por cobrar");
  });
});
