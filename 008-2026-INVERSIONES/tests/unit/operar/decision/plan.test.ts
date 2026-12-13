// R-S4 · estado del plan sobre las reglas afectadas (src/operar/decision/plan.ts). Puro. Datos inventados (FICT-*), 2027.
// Nunca se lee el texto libre de una regla (`detalle`): aquí es un cepo que lanza si alguien lo toca.
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { estadoDelPlan } from "@/operar/decision/plan";
import { reglasAfectadas } from "@/operar/simulador/reglas";
import type { OperacionSimulada, ReglaSimulada } from "@/operar/simulador/tipos";

const D = (v: string | number) => new Prisma.Decimal(v);
const dia = (iso: string) => new Date(`${iso}T00:00:00Z`);
const HOY = dia("2027-06-09");

function regla(c: Partial<ReglaSimulada> = {}): ReglaSimulada {
  const base = { id: "r1", instrumentoId: null, condicion: "MONTO_ORDEN_BAJO", nivel: D(100000), accion: "COMPRAR", cantidad: null, plazoHasta: null } as const;
  const r = { ...base, ...c } as ReglaSimulada;
  Object.defineProperty(r, "detalle", {
    enumerable: false,
    get() {
      throw new Error("se leyó el texto libre de la regla");
    },
  });
  return r;
}
const orden = (c: Partial<OperacionSimulada> = {}): OperacionSimulada => ({ instrumentoId: "FICT-A", lado: "COMPRAR", cantidad: 10n, precioLimite: D(5000), ...c });
// valor de la orden = 10 × 5.000 = 50.000
function plan(reglas: ReglaSimulada[], op = orden()) {
  const valor = op.precioLimite.mul(op.cantidad.toString());
  return estadoDelPlan({ reglasAfectadas: reglasAfectadas(reglas, op, valor, HOY) }, reglas, op, HOY);
}

describe("estadoDelPlan · mínimo por orden", () => {
  it("sin reglas: SIN_REGLA y sin mínimo", () => {
    const p = plan([]);
    expect(p.estado).toBe("SIN_REGLA");
    expect(p.minimo).toEqual({ estado: "SIN_MINIMO" });
    expect(p.nivelesNoAlcanzados).toEqual([]);
    expect(p.contrariasTocadas).toEqual([]);
  });
  it("el mínimo del portafolio, violado: MENOR_QUE_MINIMO con el ámbito, el nivel y las excepciones por verificar", () => {
    const p = plan([regla({ id: "p1", nivel: D(100000) })]);
    expect(p.estado).toBe("MENOR_QUE_MINIMO");
    expect(p.minimo).toEqual({ estado: "MENOR_QUE_MINIMO", aplica: "PORTAFOLIO", nivel: "100000", reglaId: "p1", excepciones: "POR_VERIFICAR" });
  });
  it("el valor igual al mínimo no lo viola (CUMPLE)", () => {
    const p = plan([regla({ nivel: D(50000) })]);
    expect(p.minimo).toEqual({ estado: "CUMPLE", aplica: "PORTAFOLIO", nivel: "50000" });
    expect(p.estado).toBe("EN_REGLA");
  });
  it("un peso por debajo del mínimo sí lo viola", () => {
    expect(plan([regla({ nivel: D("50000.01") })]).minimo.estado).toBe("MENOR_QUE_MINIMO");
  });
  it("la especie MANDA sobre el portafolio: más bajo en la especie y cumple aunque el del portafolio lo violaría", () => {
    const p = plan([regla({ id: "p1", nivel: D(100000) }), regla({ id: "e1", instrumentoId: "FICT-A", nivel: D(20000) })]);
    expect(p.minimo).toEqual({ estado: "CUMPLE", aplica: "ESPECIE", nivel: "20000" });
    expect(p.estado).toBe("EN_REGLA");
  });
  it("la especie MANDA también hacia el otro lado: mínimo más alto en la especie y se viola aunque el del portafolio cumpla", () => {
    const p = plan([regla({ id: "p1", nivel: D(10000) }), regla({ id: "e1", instrumentoId: "FICT-A", nivel: D(90000) })]);
    expect(p.minimo).toEqual({ estado: "MENOR_QUE_MINIMO", aplica: "ESPECIE", nivel: "90000", reglaId: "e1", excepciones: "POR_VERIFICAR" });
  });
  it("el mínimo de OTRA especie no cuenta: aplica el del portafolio", () => {
    const p = plan([regla({ id: "p1", nivel: D(100000) }), regla({ id: "x1", instrumentoId: "FICT-B", nivel: D(1000) })]);
    expect(p.minimo).toMatchObject({ estado: "MENOR_QUE_MINIMO", aplica: "PORTAFOLIO", reglaId: "p1" });
  });
  it("una regla de mínimo vencida (plazo antes de hoy) no rige", () => {
    const p = plan([regla({ nivel: D(100000), plazoHasta: dia("2027-06-08") })]);
    expect(p.minimo).toEqual({ estado: "SIN_MINIMO" });
    expect(p.estado).toBe("SIN_REGLA");
  });
  it("una regla de la especie vencida deja mandar la del portafolio", () => {
    const p = plan([regla({ id: "p1", nivel: D(100000) }), regla({ id: "e1", instrumentoId: "FICT-A", nivel: D(1000), plazoHasta: dia("2027-06-08") })]);
    expect(p.minimo).toMatchObject({ estado: "MENOR_QUE_MINIMO", aplica: "PORTAFOLIO" });
  });
});

describe("estadoDelPlan · niveles de la especie", () => {
  it("misma acción con el precio que no llega al nivel: NIVEL_NO_ALCANZADO con el nivel (VENDER sobre 6.000, precio 5.000)", () => {
    const r = regla({ id: "n1", instrumentoId: "FICT-A", condicion: "CIERRE_SOBRE", nivel: D(6125), accion: "VENDER" });
    const p = plan([r], orden({ lado: "VENDER" }));
    expect(p.estado).toBe("NIVEL_NO_ALCANZADO");
    expect(p.nivelesNoAlcanzados).toEqual([{ reglaId: "n1", condicion: "CIERRE_SOBRE", nivel: "6125", distanciaPct: "22.5" }]);
    expect(p.contrariasTocadas).toEqual([]);
  });
  it("misma acción con el nivel alcanzado: no hay NIVEL_NO_ALCANZADO (EN_REGLA)", () => {
    const r = regla({ instrumentoId: "FICT-A", condicion: "CIERRE_SOBRE", nivel: D(4000), accion: "VENDER" });
    const p = plan([r], orden({ lado: "VENDER" }));
    expect(p.nivelesNoAlcanzados).toEqual([]);
    expect(p.estado).toBe("EN_REGLA");
  });
  it("misma acción con el precio justo en el nivel: alcanzado", () => {
    const r = regla({ instrumentoId: "FICT-A", condicion: "CIERRE_SOBRE", nivel: D(5000), accion: "VENDER" });
    expect(plan([r], orden({ lado: "VENDER" })).nivelesNoAlcanzados).toEqual([]);
  });
  it("COMPRAR con CIERRE_BAJO 4.000 y precio 5.000: no llega", () => {
    const r = regla({ id: "n2", instrumentoId: "FICT-A", condicion: "CIERRE_BAJO", nivel: D(4000), accion: "COMPRAR" });
    expect(plan([r]).nivelesNoAlcanzados).toEqual([{ reglaId: "n2", condicion: "CIERRE_BAJO", nivel: "4000", distanciaPct: "-20" }]);
  });
  it("acción CONTRARIA con el nivel tocado: REGLA_CONTRARIA_TOCADA (COMPRAR con regla VENDER sobre 4.000, precio 5.000)", () => {
    const r = regla({ id: "c1", instrumentoId: "FICT-A", condicion: "CIERRE_SOBRE", nivel: D(4000), accion: "VENDER" });
    const p = plan([r]);
    expect(p.estado).toBe("REGLA_CONTRARIA_TOCADA");
    expect(p.contrariasTocadas).toEqual([{ reglaId: "c1", condicion: "CIERRE_SOBRE", nivel: "4000" }]);
    expect(p.nivelesNoAlcanzados).toEqual([]);
  });
  it("acción contraria con el nivel NO tocado: no es contraria tocada", () => {
    const r = regla({ instrumentoId: "FICT-A", condicion: "CIERRE_SOBRE", nivel: D(9000), accion: "VENDER" });
    expect(plan([r]).contrariasTocadas).toEqual([]);
  });
  it("la regla contraria justo en el nivel cuenta como tocada", () => {
    const r = regla({ id: "c2", instrumentoId: "FICT-A", condicion: "CIERRE_SOBRE", nivel: D(5000), accion: "VENDER" });
    expect(plan([r]).contrariasTocadas).toHaveLength(1);
  });
  it("una regla de nivel de OTRA especie se ignora", () => {
    const r = regla({ instrumentoId: "FICT-B", condicion: "CIERRE_BAJO", nivel: D(1000), accion: "COMPRAR" });
    expect(plan([r]).estado).toBe("SIN_REGLA");
  });
  it("una regla de nivel vencida no rige", () => {
    const r = regla({ instrumentoId: "FICT-A", condicion: "CIERRE_SOBRE", nivel: D(6125), accion: "VENDER", plazoHasta: dia("2027-06-01") });
    expect(plan([r], orden({ lado: "VENDER" })).estado).toBe("SIN_REGLA");
  });
});

describe("estadoDelPlan · empates y candado", () => {
  it("mínimo violado y contraria tocada a la vez: el estado es MENOR_QUE_MINIMO y las dos listas siguen completas", () => {
    const p = plan([regla({ id: "p1", nivel: D(100000) }), regla({ id: "c1", instrumentoId: "FICT-A", condicion: "CIERRE_SOBRE", nivel: D(4000), accion: "VENDER" })]);
    expect(p.estado).toBe("MENOR_QUE_MINIMO");
    expect(p.contrariasTocadas).toHaveLength(1);
  });
  it("contraria tocada y nivel no alcanzado a la vez: REGLA_CONTRARIA_TOCADA", () => {
    const p = plan([
      regla({ id: "c1", instrumentoId: "FICT-A", condicion: "CIERRE_SOBRE", nivel: D(4000), accion: "VENDER" }),
      regla({ id: "n1", instrumentoId: "FICT-A", condicion: "CIERRE_BAJO", nivel: D(3000), accion: "COMPRAR" }),
    ]);
    expect(p.estado).toBe("REGLA_CONTRARIA_TOCADA");
    expect(p.nivelesNoAlcanzados).toHaveLength(1);
  });
  it("CANDADO: nunca lee ni devuelve el texto libre (el cepo no lanza y el resultado no lo trae)", () => {
    const r = regla({ id: "p1", nivel: D(100000) });
    const p = plan([r, regla({ id: "n1", instrumentoId: "FICT-A", condicion: "CIERRE_BAJO", nivel: D(4000), accion: "COMPRAR" })]);
    expect(JSON.stringify(p)).not.toContain("detalle");
    expect(JSON.stringify(p)).not.toContain("texto libre");
  });
  it("no cambia lo que recibe", () => {
    const reglas = [regla({ id: "p1" })];
    const antes = reglas.map((x) => ({ ...x }));
    plan(reglas);
    expect(reglas.map((x) => ({ ...x }))).toEqual(antes);
  });
});

describe("estadoDelPlan · dos mínimos en el mismo ámbito: gana el más alto", () => {
  it("portafolio, los dos violados: se informa el más alto, en cualquier orden de la lista", () => {
    const a = regla({ id: "p-83", nivel: D(83750) });
    const b = regla({ id: "p-100", nivel: D(100000) });
    for (const reglas of [[a, b], [b, a]]) {
      expect(plan(reglas).minimo).toEqual({ estado: "MENOR_QUE_MINIMO", aplica: "PORTAFOLIO", nivel: "100000", reglaId: "p-100", excepciones: "POR_VERIFICAR" });
    }
  });
  it("portafolio, solo el más bajo se cumple y el más alto se viola: el violado es el que se informa", () => {
    const p = plan([regla({ id: "p-40", nivel: D(40000) }), regla({ id: "p-90", nivel: D(90000) })]);
    expect(p.minimo).toMatchObject({ estado: "MENOR_QUE_MINIMO", reglaId: "p-90", nivel: "90000" });
  });
  it("portafolio, los dos se cumplen: CUMPLE con el más alto", () => {
    expect(plan([regla({ id: "p-20", nivel: D(20000) }), regla({ id: "p-40", nivel: D(40000) })]).minimo).toEqual({ estado: "CUMPLE", aplica: "PORTAFOLIO", nivel: "40000" });
  });
  it("especie, los dos violados: el más alto de la especie, y el del portafolio no cuenta", () => {
    const p = plan([
      regla({ id: "e-61", instrumentoId: "FICT-A", nivel: D(61250) }), regla({ id: "e-95", instrumentoId: "FICT-A", nivel: D(95000) }),
      regla({ id: "p-99", nivel: D(990000) }),
    ]);
    expect(p.minimo).toMatchObject({ estado: "MENOR_QUE_MINIMO", aplica: "ESPECIE", reglaId: "e-95", nivel: "95000" });
  });
});

describe("estadoDelPlan · inmutable", () => {
  const congelado = (x: unknown): boolean => x === null || typeof x !== "object" || (Object.isFrozen(x) && Object.values(x).every(congelado));
  it("el estado y todo lo que contiene están congelados (mínimo violado, contrarias y niveles)", () => {
    const p = plan([
      regla({ id: "p1", nivel: D(100000) }),
      regla({ id: "c1", instrumentoId: "FICT-A", condicion: "CIERRE_SOBRE", nivel: D(4000), accion: "VENDER" }),
      regla({ id: "n1", instrumentoId: "FICT-A", condicion: "CIERRE_BAJO", nivel: D(4000), accion: "COMPRAR" }),
    ]);
    expect(p.nivelesNoAlcanzados).toHaveLength(1);
    expect(p.contrariasTocadas).toHaveLength(1);
    expect(Object.isFrozen(p)).toBe(true);
    expect(Object.isFrozen(p.minimo)).toBe(true);
    expect(Object.isFrozen(p.nivelesNoAlcanzados)).toBe(true);
    expect(Object.isFrozen(p.nivelesNoAlcanzados[0])).toBe(true);
    expect(Object.isFrozen(p.contrariasTocadas)).toBe(true);
    expect(Object.isFrozen(p.contrariasTocadas[0])).toBe(true);
    expect(congelado(p)).toBe(true);
  });
  it("también el estado sin reglas", () => {
    const p = plan([]);
    expect(Object.isFrozen(p) && Object.isFrozen(p.minimo) && Object.isFrozen(p.nivelesNoAlcanzados)).toBe(true);
  });
});
