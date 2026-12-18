// R-S4 · el veredicto con reglas duras por lado (NO_COMPRAR, NO_VENDER, NO_TOCAR): NO citando TODAS las reglas duras con su texto; el borde
// del umbral («baja» es < umbral); la versión. Datos inventados (FICTICIA-*), 2027.
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { UMBRAL_PROBABILIDAD_BAJA_OMISION, VERSION_VEREDICTO } from "@/operar/decision/parametros";
import type { EstadoPlan } from "@/operar/decision/plan";
import type { DecisionProbabilidad } from "@/operar/decision/probabilidad";
import { veredicto, type EntradaVeredicto } from "@/operar/decision/veredicto";

const D = (v: string | number) => new Prisma.Decimal(v);
const U = UMBRAL_PROBABILIDAD_BAJA_OMISION;
const ok = (p3: number): DecisionProbabilidad => ({
  estado: "OK", referencia: 1000,
  horizontes: [1, 3, 6, 12].map((mes) => ({ mes, probabilidad: mes === 3 ? p3 : 0, ganancia: { mediana: D(0), p5: D(0), p95: D(0) }, abanico: { p5: 1, p50: 1, p95: 1 } })),
});
const LIBRE: EstadoPlan = { estado: "EN_REGLA", minimo: { estado: "SIN_MINIMO" }, nivelesNoAlcanzados: [], contrariasTocadas: [], prohibiciones: [] };
const entrada = (c: Partial<EntradaVeredicto> = {}): EntradaVeredicto => ({ lado: "COMPRAR", sinTarifa: false, decision: ok(0.8), gananciaRealizada: null, dividendo: { tipo: "SIN_DECRETO" }, plan: LIBRE, ...c });
const NO_COMPRAR = { reglaId: "np1", accion: "NO_COMPRAR", texto: "FICTICIA-A: no comprar más" } as const;
const MINIMO: EstadoPlan["minimo"] = { estado: "MENOR_QUE_MINIMO", aplica: "PORTAFOLIO", nivel: "4837000", reglaId: "m1", excepciones: "POR_VERIFICAR" };

describe("veredicto · reglas duras por lado", () => {
  it("una prohibición del plan: NO con el motivo PLAN_PROHIBE (regla, acción y texto), sin espera", () => {
    const v = veredicto(entrada({ plan: { ...LIBRE, estado: "PLAN_PROHIBE", prohibiciones: [NO_COMPRAR] } }), U);
    expect(v.veredicto).toBe("NO");
    expect(v.motivos).toEqual([{ codigo: "PLAN_PROHIBE", reglaId: "np1", accion: "NO_COMPRAR", texto: "FICTICIA-A: no comprar más" }]);
    expect(v.espera).toBeNull();
  });
  it("cita TODAS las reglas duras: el mínimo de $ 4,8 M y «FICTICIA-A: no comprar más» a la vez, más una contraria tocada", () => {
    const plan: EstadoPlan = {
      estado: "MENOR_QUE_MINIMO", minimo: MINIMO, nivelesNoAlcanzados: [], prohibiciones: [NO_COMPRAR, { reglaId: "nt1", accion: "NO_TOCAR", texto: "FICTICIA-A: no tocar" }],
      contrariasTocadas: [{ reglaId: "c1", condicion: "CIERRE_SOBRE", nivel: "4000" }],
    };
    const v = veredicto(entrada({ plan }), U);
    expect(v.veredicto).toBe("NO");
    expect(v.motivos.map((m) => m.codigo)).toEqual(["MENOR_QUE_MINIMO", "PLAN_PROHIBE", "PLAN_PROHIBE", "REGLA_CONTRARIA_TOCADA"]);
    expect(v.motivos[1]).toMatchObject({ texto: "FICTICIA-A: no comprar más" });
    expect(v.motivos[2]).toMatchObject({ accion: "NO_TOCAR" });
  });
  it("gana sobre SIN VEREDICTO (la regla dura no necesita tarifa) y sobre ESPERAR", () => {
    const plan: EstadoPlan = { ...LIBRE, estado: "PLAN_PROHIBE", prohibiciones: [NO_COMPRAR] };
    expect(veredicto(entrada({ plan, sinTarifa: true, decision: null }), U).veredicto).toBe("NO");
  });
  it("una venta con la regla que permite vender: ninguna prohibición llega y el veredicto sigue su camino", () => {
    expect(veredicto(entrada({ lado: "VENDER", gananciaRealizada: D(10) }), U).veredicto).toBe("SI");
  });
});

describe("veredicto · el borde del umbral y la versión", () => {
  it("con exactamente 50 % NO es baja (SÍ); con 49,9 % sí (ESPERAR por PROBABILIDAD_BAJA)", () => {
    expect(veredicto(entrada({ decision: ok(0.5) }), 0.5).veredicto).toBe("SI");
    const v = veredicto(entrada({ decision: ok(0.499) }), 0.5);
    expect(v.veredicto).toBe("ESPERAR");
    expect(v.motivos).toEqual([{ codigo: "PROBABILIDAD_BAJA", probabilidad: 0.499, umbral: 0.5 }]);
  });
  it("sube la versión de las reglas del veredicto", () => {
    expect(VERSION_VEREDICTO).toBe("veredicto-v7");
    expect(veredicto(entrada(), U).version).toBe("veredicto-v7");
  });
});
