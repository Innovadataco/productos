// R-S4 · reglas duras POR LADO (src/operar/decision/plan.ts): NO_COMPRAR, NO_VENDER y NO_TOCAR frenan según el lado de la orden;
// NO_ACTUAR no tiene efecto; una condicional de la MISMA especie y del MISMO lado que se cumple gana sobre la prohibición; el mínimo por
// orden (MONTO_ORDEN_BAJO) frena una compra chica con el precio por acción bien multiplicado. Datos inventados (FICTICIA-*, .ficticio.), 2027.
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { estadoDelPlan } from "@/operar/decision/plan";
import { reglasAfectadas } from "@/operar/simulador/reglas";
import type { OperacionSimulada, ReglaSimulada } from "@/operar/simulador/tipos";

const D = (v: string | number) => new Prisma.Decimal(v);
const dia = (iso: string) => new Date(`${iso}T00:00:00Z`);
const HOY = dia("2027-06-09");
const A = "FICTICIA-A";
const B = "FICTICIA-B";

const regla = (c: Partial<ReglaSimulada> = {}): ReglaSimulada =>
  ({ id: "r1", instrumentoId: A, condicion: "NINGUNA", nivel: null, accion: "NO_COMPRAR", cantidad: null, plazoHasta: null, detalle: "FICTICIA-A: no comprar más", ...c });
const orden = (c: Partial<OperacionSimulada> = {}): OperacionSimulada => ({ instrumentoId: A, lado: "COMPRAR", cantidad: 1000n, precioLimite: D(5000), ...c });
function plan(reglas: ReglaSimulada[], op = orden()) {
  const valor = op.precioLimite.mul(op.cantidad.toString());
  return estadoDelPlan({ reglasAfectadas: reglasAfectadas(reglas, op, valor, HOY) }, reglas, op, HOY);
}
const venta = (c: Partial<OperacionSimulada> = {}) => orden({ lado: "VENDER", ...c });
const prohibe = (reglaId: string, accion: string, texto: string) => ({ reglaId, accion, texto });

describe("estadoDelPlan · NO_COMPRAR", () => {
  it("frena la COMPRA de la especie: estado PLAN_PROHIBE con la regla, su acción y su texto", () => {
    const p = plan([regla({ id: "np1" })]);
    expect(p.estado).toBe("PLAN_PROHIBE");
    expect(p.prohibiciones).toEqual([prohibe("np1", "NO_COMPRAR", "FICTICIA-A: no comprar más")]);
  });
  it("NO frena la VENTA de la especie", () => {
    const p = plan([regla()], venta());
    expect(p.prohibiciones).toEqual([]);
    expect(p.estado).not.toBe("PLAN_PROHIBE");
  });
  it("una NO_COMPRAR de OTRA especie no afecta", () => {
    expect(plan([regla({ instrumentoId: B })]).prohibiciones).toEqual([]);
  });
  it("una condicional COMPRAR de la misma especie que se cumple (CIERRE_BAJO sobre el precio) gana sobre la prohibición", () => {
    const p = plan([regla(), regla({ id: "c1", condicion: "CIERRE_BAJO", nivel: D(6137), accion: "COMPRAR", detalle: "FICTICIA-A: comprar si cae" })]);
    expect(p.prohibiciones).toEqual([]);
    expect(p.estado).toBe("EN_REGLA");
  });
  it("una condicional COMPRAR que NO se cumple (el precio no llega al nivel): rige la prohibición", () => {
    const p = plan([regla({ id: "np1" }), regla({ id: "c1", condicion: "CIERRE_BAJO", nivel: D(4000), accion: "COMPRAR" })]);
    expect(p.prohibiciones).toEqual([prohibe("np1", "NO_COMPRAR", "FICTICIA-A: no comprar más")]);
    expect(p.nivelesNoAlcanzados).toHaveLength(1);
  });
  it("una condicional VENDER que se cumple NO levanta la prohibición de comprar", () => {
    const p = plan([regla(), regla({ id: "c1", condicion: "CIERRE_BAJO", nivel: D(6137), accion: "VENDER" })]);
    expect(p.prohibiciones).toHaveLength(1);
  });
  it("una condicional de OTRA especie o vencida no levanta la prohibición", () => {
    expect(plan([regla(), regla({ id: "c1", instrumentoId: B, condicion: "CIERRE_BAJO", nivel: D(6137), accion: "COMPRAR" })]).prohibiciones).toHaveLength(1);
    expect(plan([regla(), regla({ id: "c1", condicion: "CIERRE_BAJO", nivel: D(6137), accion: "COMPRAR", plazoHasta: dia("2027-06-08") })]).prohibiciones).toHaveLength(1);
  });
  it("vencida (plazo antes de hoy) deja de regir; con el plazo hoy todavía rige", () => {
    expect(plan([regla({ plazoHasta: dia("2027-06-08") })]).prohibiciones).toEqual([]);
    expect(plan([regla({ plazoHasta: dia("2027-06-09") })]).prohibiciones).toHaveLength(1);
  });
});

describe("estadoDelPlan · NO_VENDER", () => {
  const noVender = (c: Partial<ReglaSimulada> = {}) => regla({ id: "nv1", accion: "NO_VENDER", detalle: "FICTICIA-A: mantener", ...c });
  it("frena la VENTA y no la COMPRA", () => {
    expect(plan([noVender()], venta()).prohibiciones).toEqual([prohibe("nv1", "NO_VENDER", "FICTICIA-A: mantener")]);
    expect(plan([noVender()], venta()).estado).toBe("PLAN_PROHIBE");
    expect(plan([noVender()]).prohibiciones).toEqual([]);
  });
  it("FICTICIA-B: CIERRE_BAJO <nivel> → VENDER con el cierre bajo el nivel: vender queda permitido y no rige la prohibición", () => {
    const r = [noVender({ instrumentoId: B }), regla({ id: "c1", instrumentoId: B, condicion: "CIERRE_BAJO", nivel: D(6137), accion: "VENDER" })];
    expect(plan(r, venta({ instrumentoId: B })).prohibiciones).toEqual([]);
  });
  it("FICTICIA-B con el cierre que NO queda bajo el nivel: rige la prohibición", () => {
    const r = [noVender({ instrumentoId: B }), regla({ id: "c1", instrumentoId: B, condicion: "CIERRE_BAJO", nivel: D(4000), accion: "VENDER" })];
    expect(plan(r, venta({ instrumentoId: B })).prohibiciones).toHaveLength(1);
  });
  it("con plazoHasta pasado ya no rige", () => {
    expect(plan([noVender({ plazoHasta: dia("2027-06-01") })], venta()).prohibiciones).toEqual([]);
  });
});

describe("estadoDelPlan · NO_TOCAR y NO_ACTUAR", () => {
  it("NO_TOCAR frena la compra y la venta", () => {
    const r = [regla({ id: "nt1", accion: "NO_TOCAR", detalle: "FICTICIA-A: no tocar" })];
    expect(plan(r).prohibiciones).toEqual([prohibe("nt1", "NO_TOCAR", "FICTICIA-A: no tocar")]);
    expect(plan(r, venta()).prohibiciones).toEqual([prohibe("nt1", "NO_TOCAR", "FICTICIA-A: no tocar")]);
  });
  it("NO_TOCAR cede ante una condicional del mismo lado que se cumple", () => {
    const r = [regla({ accion: "NO_TOCAR" }), regla({ id: "c1", condicion: "CIERRE_SOBRE", nivel: D(4000), accion: "VENDER" })];
    expect(plan(r, venta()).prohibiciones).toEqual([]);
    expect(plan(r).prohibiciones).toHaveLength(1);
  });
  it("NO_ACTUAR con condición NINGUNA no tiene efecto (compra ni venta)", () => {
    const r = [regla({ accion: "NO_ACTUAR", detalle: "Mantener; no comprar más (ficticia)" })];
    expect(plan(r).prohibiciones).toEqual([]);
    expect(plan(r, venta()).prohibiciones).toEqual([]);
    expect(plan(r).estado).not.toBe("PLAN_PROHIBE");
  });
  it("una prohibición NO es una regla contraria: no aparece en contrariasTocadas", () => {
    const r = [regla({ id: "np2", condicion: "CIERRE_SOBRE", nivel: D(4000), accion: "NO_COMPRAR" })];
    expect(plan(r, venta()).contrariasTocadas).toEqual([]);
  });
  it("varias prohibiciones a la vez: todas, en el orden del plan", () => {
    const r = [regla({ id: "a", accion: "NO_COMPRAR", detalle: "uno" }), regla({ id: "b", accion: "NO_TOCAR", detalle: "dos" })];
    expect(plan(r).prohibiciones.map((x) => x.reglaId)).toEqual(["a", "b"]);
  });
  it("el texto se cita sin saltos de línea ni controles y con tope de largo", () => {
    const largo = `${"x".repeat(500)}`;
    const p = plan([regla({ detalle: "uno\ndos\u0000\ttres" }), regla({ id: "r2", detalle: largo })]);
    expect(p.prohibiciones[0]!.texto).toBe("uno dos tres");
    expect(p.prohibiciones[1]!.texto.length).toBeLessThanOrEqual(280);
    expect(p.prohibiciones[1]!.texto.endsWith("…")).toBe(true);
  });
  it("el estado queda inmutable", () => {
    expect(Object.isFrozen(plan([regla()]).prohibiciones)).toBe(true);
  });
});

describe("estadoDelPlan · mínimo por orden frena una compra chica (precio por acción × cantidad)", () => {
  const minimo = (c: Partial<ReglaSimulada> = {}) => regla({ id: "m1", instrumentoId: null, condicion: "MONTO_ORDEN_BAJO", nivel: D(4_837_000), accion: "COMPRAR", detalle: "Mínimo de $ 4,8 M (ficticia)", ...c });
  it("1.000 acciones a $ 2.000 = $ 2 M contra un mínimo de $ 4,8 M: MENOR_QUE_MINIMO", () => {
    const p = plan([minimo()], orden({ cantidad: 1000n, precioLimite: D(2000) }));
    expect(p.estado).toBe("MENOR_QUE_MINIMO");
    expect(p.minimo).toMatchObject({ estado: "MENOR_QUE_MINIMO", aplica: "PORTAFOLIO", nivel: "4837000", reglaId: "m1" });
  });
  it("1.000 acciones a $ 6.137 = $ 6,1 M (y justo $ 4,8 M): no frena", () => {
    expect(plan([minimo()], orden({ cantidad: 1000n, precioLimite: D(6137) })).minimo.estado).toBe("CUMPLE");
    expect(plan([minimo()], orden({ cantidad: 1000n, precioLimite: D(4837) })).minimo.estado).toBe("CUMPLE");
  });
  it("el mínimo y la prohibición a la vez: las dos quedan en el estado", () => {
    const p = plan([minimo(), regla({ id: "np1" })], orden({ cantidad: 1000n, precioLimite: D(2000) }));
    expect(p.minimo.estado).toBe("MENOR_QUE_MINIMO");
    expect(p.prohibiciones).toHaveLength(1);
  });
});

describe("estadoDelPlan · la condicional anula SOLO en su mismo lado", () => {
  const venderBajo = regla({ id: "cv", condicion: "CIERRE_BAJO", nivel: D(6137), accion: "VENDER" });
  it("una VENDER que se cumple permite vender aunque haya NO_VENDER o NO_TOCAR, pero la COMPRA sigue prohibida", () => {
    for (const accion of ["NO_VENDER", "NO_TOCAR"] as const) {
      const r = [regla({ id: "p", accion }), venderBajo];
      expect(plan(r, venta()).prohibiciones, `${accion} venta`).toEqual([]);
      if (accion === "NO_TOCAR") expect(plan(r).prohibiciones, `${accion} compra`).toHaveLength(1);
    }
  });
  it("una COMPRAR que se cumple permite comprar con NO_COMPRAR o NO_TOCAR, pero la VENTA de NO_TOCAR sigue prohibida", () => {
    const comprarBajo = regla({ id: "cc", condicion: "CIERRE_BAJO", nivel: D(6137), accion: "COMPRAR" });
    expect(plan([regla({ accion: "NO_COMPRAR" }), comprarBajo]).prohibiciones).toEqual([]);
    expect(plan([regla({ accion: "NO_TOCAR" }), comprarBajo], venta()).prohibiciones).toHaveLength(1);
  });
});

describe("estadoDelPlan · el texto citado", () => {
  it("quita también U+FEFF, U+2060, U+061C y U+00AD (marcas invisibles)", () => {
    const p = plan([regla({ detalle: "a\uFEFFb\u2060c\u061Cd\u00ADe" })]);
    expect(p.prohibiciones[0]!.texto).toBe("a b c d e");
  });
  it("el corte de 280 no parte un par sustituto (emoji): 280 puntos de código como máximo y sin media pareja", () => {
    const largo = "😀".repeat(400);
    const t = plan([regla({ detalle: largo })]).prohibiciones[0]!.texto;
    expect(Array.from(t).length).toBeLessThanOrEqual(280);
    expect(t.endsWith("…")).toBe(true);
    expect(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(t)).toBe(false);
  });
});

describe("estadoDelPlan · el mínimo por orden frena SOLO compras", () => {
  const minimo = regla({ id: "m1", instrumentoId: null, condicion: "MONTO_ORDEN_BAJO", nivel: D(4_837_000), accion: "COMPRAR", detalle: "Mínimo (ficticia)" });
  it("una compra por debajo del mínimo se frena; una venta por debajo NO", () => {
    expect(plan([minimo], orden({ cantidad: 1000n, precioLimite: D(2000) })).estado).toBe("MENOR_QUE_MINIMO");
    const v = plan([minimo], venta({ cantidad: 1000n, precioLimite: D(2000) }));
    expect(v.estado).not.toBe("MENOR_QUE_MINIMO");
    expect(v.minimo.estado).not.toBe("MENOR_QUE_MINIMO");
  });
  it("la regla de monto no marca la venta como afectada", () => {
    const op = venta({ cantidad: 1000n, precioLimite: D(2000) });
    expect(reglasAfectadas([minimo], op, D(2_000_000), HOY)).toEqual([]);
  });
});
