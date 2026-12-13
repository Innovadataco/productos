// R-S4 · el veredicto y su precedencia (src/operar/decision/veredicto.ts). Puro; solo códigos. Datos inventados (FICT-*), 2027.
// Precedencia: 1 NO por regla dura · 2 SIN_VEREDICTO · 3 ESPERAR nivel · 4 ESPERAR fecha ex · 5 ESPERAR probabilidad · 6 SÍ.
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { IMPUESTOS_POR_CONFIRMAR, type EfectoConDecreto, type EfectoDelDividendo } from "@/operar/decision/dividendo";
import { HORIZONTE_VEREDICTO_MESES, UMBRAL_PROBABILIDAD_BAJA_OMISION, VERSION_VEREDICTO } from "@/operar/decision/parametros";
import type { EstadoPlan } from "@/operar/decision/plan";
import type { DecisionProbabilidad } from "@/operar/decision/probabilidad";
import { veredicto, type EntradaVeredicto } from "@/operar/decision/veredicto";

const D = (v: string | number) => new Prisma.Decimal(v);
const dia = (iso: string) => new Date(`${iso}T00:00:00Z`);
const U = UMBRAL_PROBABILIDAD_BAJA_OMISION;

const PLAN_LIBRE: EstadoPlan = { estado: "EN_REGLA", minimo: { estado: "SIN_MINIMO" }, nivelesNoAlcanzados: [], contrariasTocadas: [], prohibiciones: [] };
const MENOR: EstadoPlan = {
  estado: "MENOR_QUE_MINIMO", nivelesNoAlcanzados: [], contrariasTocadas: [], prohibiciones: [],
  minimo: { estado: "MENOR_QUE_MINIMO", aplica: "ESPECIE", nivel: "90000", reglaId: "e1", excepciones: "POR_VERIFICAR" },
};
const CONTRARIA: EstadoPlan = { ...PLAN_LIBRE, estado: "REGLA_CONTRARIA_TOCADA", contrariasTocadas: [{ reglaId: "c1", condicion: "CIERRE_SOBRE", nivel: "4000" }] };
const NIVEL: EstadoPlan = { ...PLAN_LIBRE, estado: "NIVEL_NO_ALCANZADO", nivelesNoAlcanzados: [{ reglaId: "n1", condicion: "CIERRE_SOBRE", nivel: "6125", distanciaPct: "22.5" }] };

/** Probabilidad a 3 m = p3; los otros horizontes en 0, para que usar otro mes cambie el resultado. */
const ok = (p3: number): DecisionProbabilidad => ({
  estado: "OK", referencia: 1000,
  horizontes: [1, 3, 6, 12].map((mes) => ({ mes, probabilidad: mes === HORIZONTE_VEREDICTO_MESES ? p3 : 0, ganancia: { mediana: D(0), p5: D(0), p95: D(0) }, abanico: { p5: 1, p50: 1, p95: 1 } })),
});
const dividendo = (c: Partial<EfectoConDecreto> = {}): EfectoDelDividendo => ({
  tipo: "CON_DECRETO", fechaEx: dia("2027-06-16"), fechaPago: dia("2027-06-23"), valorPorAccion: D("2.5"), decretos: [], cobra: "NO_CUMPLE",
  bruto: D(250), equilibrioConDividendo: null, brutoQueDejaDeCobrar: D(250), brutoQuePodriaDejarDeCobrar: null, diasHabilesALaEx: 5,
  exEnDiaNoHabil: false, calendarioCubreLaEx: true, impuestos: IMPUESTOS_POR_CONFIRMAR, otrasCuotas: [], enUsd: [], ...c,
});
const entrada = (c: Partial<EntradaVeredicto> = {}): EntradaVeredicto => ({
  lado: "COMPRAR", sinTarifa: false, decision: ok(0.8), gananciaRealizada: null, dividendo: { tipo: "SIN_DECRETO" }, plan: PLAN_LIBRE, ...c,
});
const venta = (c: Partial<EntradaVeredicto> = {}) => entrada({ lado: "VENDER", gananciaRealizada: D(-100), dividendo: dividendo(), ...c });
const codigos = (v: ReturnType<typeof veredicto>) => v.motivos.map((m) => m.codigo);

describe("veredicto · constantes", () => {
  it("umbral 0,5, horizonte 3 meses y versión veredicto-v6", () => {
    expect(UMBRAL_PROBABILIDAD_BAJA_OMISION).toBe(0.5);
    expect(HORIZONTE_VEREDICTO_MESES).toBe(3);
    expect(VERSION_VEREDICTO).toBe("veredicto-v6");
  });
  it("lleva la versión y el horizonte en la salida", () => {
    const v = veredicto(entrada(), U);
    expect(v.version).toBe("veredicto-v6");
    expect(v.horizonteMeses).toBe(3);
  });
});

describe("veredicto · 1 · NO por regla dura (primero)", () => {
  it("menor que el mínimo: NO con MENOR_QUE_MINIMO, el ámbito y el nivel", () => {
    const v = veredicto(entrada({ plan: MENOR }), U);
    expect(v.veredicto).toBe("NO");
    expect(v.motivos).toEqual([{ codigo: "MENOR_QUE_MINIMO", aplica: "ESPECIE", nivel: "90000", reglaId: "e1" }]);
    expect(v.espera).toBeNull();
  });
  it("regla contraria tocada: NO con REGLA_CONTRARIA_TOCADA", () => {
    const v = veredicto(entrada({ plan: CONTRARIA }), U);
    expect(v.veredicto).toBe("NO");
    expect(v.motivos).toEqual([{ codigo: "REGLA_CONTRARIA_TOCADA", reglaId: "c1", nivel: "4000" }]);
  });
  it("las dos reglas duras a la vez: un NO con los dos motivos", () => {
    const v = veredicto(entrada({ plan: { ...MENOR, contrariasTocadas: CONTRARIA.contrariasTocadas } }), U);
    expect(v.veredicto).toBe("NO");
    expect(codigos(v)).toEqual(["MENOR_QUE_MINIMO", "REGLA_CONTRARIA_TOCADA"]);
  });
  it("EMPATE · bajo el mínimo y SIN tarifa: NO, no SIN_VEREDICTO", () => {
    const v = veredicto(entrada({ plan: MENOR, sinTarifa: true, decision: null }), U);
    expect(v.veredicto).toBe("NO");
    expect(codigos(v)).toEqual(["MENOR_QUE_MINIMO"]);
  });
  it("EMPATE · contraria tocada y sin tarifa: NO", () => {
    expect(veredicto(entrada({ plan: CONTRARIA, sinTarifa: true, decision: null }), U).veredicto).toBe("NO");
  });
  it("EMPATE · bajo el mínimo con historia corta o sin cierres: NO", () => {
    expect(veredicto(entrada({ plan: MENOR, decision: { estado: "HISTORIA_CORTA", dias: 30 } }), U).veredicto).toBe("NO");
    expect(veredicto(entrada({ plan: MENOR, decision: { estado: "SIN_CIERRES" } }), U).veredicto).toBe("NO");
  });
  it("EMPATE · NO le gana a ESPERAR por nivel, por dividendo y por probabilidad", () => {
    const base = { ...MENOR, nivelesNoAlcanzados: NIVEL.nivelesNoAlcanzados };
    expect(veredicto(venta({ plan: base, decision: ok(0.01), dividendo: dividendo() }), U).veredicto).toBe("NO");
  });
});

describe("veredicto · 2 · SIN_VEREDICTO", () => {
  it("sin tarifa: SIN_VEREDICTO con SIN_TARIFA", () => {
    const v = veredicto(entrada({ sinTarifa: true, decision: null }), U);
    expect(v.veredicto).toBe("SIN_VEREDICTO");
    expect(v.motivos).toEqual([{ codigo: "SIN_TARIFA" }]);
    expect(v.espera).toBeNull();
  });
  it("historia corta: SIN_VEREDICTO con HISTORIA_CORTA y los días", () => {
    const v = veredicto(entrada({ decision: { estado: "HISTORIA_CORTA", dias: 30 } }), U);
    expect(v.veredicto).toBe("SIN_VEREDICTO");
    expect(v.motivos).toEqual([{ codigo: "HISTORIA_CORTA", dias: 30 }]);
  });
  it("sin cierres: SIN_VEREDICTO con SIN_CIERRES", () => {
    const v = veredicto(entrada({ decision: { estado: "SIN_CIERRES" } }), U);
    expect(v.veredicto).toBe("SIN_VEREDICTO");
    expect(v.motivos).toEqual([{ codigo: "SIN_CIERRES" }]);
  });
  it("nunca inventa un NO: faltando datos sin regla dura no sale NO", () => {
    for (const d of [null, { estado: "HISTORIA_CORTA", dias: 5 }, { estado: "SIN_CIERRES" }] as const) {
      expect(veredicto(entrada({ sinTarifa: d === null, decision: d }), U).veredicto).toBe("SIN_VEREDICTO");
    }
  });
  it("EMPATE · SIN_VEREDICTO le gana a ESPERAR por nivel, por dividendo y por probabilidad", () => {
    expect(veredicto(entrada({ plan: NIVEL, sinTarifa: true, decision: null }), U).veredicto).toBe("SIN_VEREDICTO");
    expect(veredicto(venta({ decision: { estado: "SIN_CIERRES" }, dividendo: dividendo() }), U).veredicto).toBe("SIN_VEREDICTO");
  });
  it("decisión ausente CON tarifa es un error de quien llama", () => {
    expect(() => veredicto(entrada({ decision: null }), U)).toThrow(RangeError);
  });
});

describe("veredicto · 3 · ESPERAR hasta el nivel", () => {
  it("regla de la misma acción con NIVEL_NO_ALCANZADO: ESPERAR con el nivel", () => {
    const v = veredicto(entrada({ plan: NIVEL }), U);
    expect(v.veredicto).toBe("ESPERAR");
    expect(v.motivos).toEqual([{ codigo: "NIVEL_NO_ALCANZADO", reglaId: "n1", nivel: "6125" }]);
    expect(v.espera).toEqual({ tipo: "NIVEL", nivel: "6125" });
  });
  it("EMPATE · el nivel le gana a la espera por dividendo y a la de probabilidad", () => {
    const v = veredicto(venta({ plan: NIVEL, dividendo: dividendo(), decision: ok(0.01) }), U);
    expect(v.espera).toEqual({ tipo: "NIVEL", nivel: "6125" });
    expect(codigos(v)).toEqual(["NIVEL_NO_ALCANZADO"]);
  });
});

describe("veredicto · 3 · varios niveles no alcanzados", () => {
  const lejos = { reglaId: "n-lejos", condicion: "CIERRE_SOBRE", nivel: "7000", distanciaPct: "40" } as const;
  const cerca = { reglaId: "n-cerca", condicion: "CIERRE_BAJO", nivel: "4375", distanciaPct: "-10" } as const;
  const conNiveles = (...n: EstadoPlan["nivelesNoAlcanzados"]): EstadoPlan => ({ ...NIVEL, nivelesNoAlcanzados: n });
  it("espera el nivel MÁS CERCANO al precio (por distancia absoluta), sea cual sea el orden de la lista", () => {
    for (const plan of [conNiveles(lejos, cerca), conNiveles(cerca, lejos)]) {
      const v = veredicto(entrada({ plan }), U);
      expect(v.veredicto).toBe("ESPERAR");
      expect(v.espera).toEqual({ tipo: "NIVEL", nivel: "4375" });
    }
  });
  it("los motivos listan TODOS los niveles, el más cercano primero, en cualquier orden de entrada", () => {
    const esperado = [{ codigo: "NIVEL_NO_ALCANZADO", reglaId: "n-cerca", nivel: "4375" }, { codigo: "NIVEL_NO_ALCANZADO", reglaId: "n-lejos", nivel: "7000" }];
    expect(veredicto(entrada({ plan: conNiveles(lejos, cerca) }), U).motivos).toEqual(esperado);
    expect(veredicto(entrada({ plan: conNiveles(cerca, lejos) }), U).motivos).toEqual(esperado);
  });
  it("a igual distancia queda primero el de la lista", () => {
    const gemelo = { ...cerca, reglaId: "n-gemelo", distanciaPct: "10" };
    expect(codigos(veredicto(entrada({ plan: conNiveles(gemelo, cerca) }), U))).toEqual(["NIVEL_NO_ALCANZADO", "NIVEL_NO_ALCANZADO"]);
    expect(veredicto(entrada({ plan: conNiveles(gemelo, cerca) }), U).motivos[0]).toMatchObject({ reglaId: "n-gemelo" });
  });
});

describe("veredicto · 4 · ESPERAR hasta la fecha ex", () => {
  it("venta bajo el equilibrio y el dividendo que deja de cobrar la cubre: ESPERAR hasta la fecha ex", () => {
    const v = veredicto(venta({ gananciaRealizada: D(-100), dividendo: dividendo({ brutoQueDejaDeCobrar: D(250) }) }), U);
    expect(v.veredicto).toBe("ESPERAR");
    expect(v.motivos).toEqual([{ codigo: "DIVIDENDO_PENDIENTE", fechaEx: "2027-06-16", bruto: "250", diferencia: "100" }]);
    expect(v.espera).toEqual({ tipo: "FECHA_EX", fechaEx: "2027-06-16" });
  });
  it("borde: el dividendo igual a la diferencia la cubre", () => {
    expect(veredicto(venta({ gananciaRealizada: D(-250) }), U).veredicto).toBe("ESPERAR");
  });
  it("borde: un centavo menos de lo que falta no la cubre (SÍ, con el dato)", () => {
    const v = veredicto(venta({ gananciaRealizada: D("-250.01") }), U);
    expect(v.veredicto).toBe("SI");
    expect(v.datos.dividendoPendiente).toEqual({ fechaEx: "2027-06-16", cobra: "NO_CUMPLE", brutoQueDejaDeCobrar: "250", brutoQuePodriaDejarDeCobrar: null });
  });
  it("venta SOBRE el equilibrio: no hay ESPERAR por dividendo; el dato queda en datos", () => {
    const v = veredicto(venta({ gananciaRealizada: D(500) }), U);
    expect(v.veredicto).toBe("SI");
    expect(v.espera).toBeNull();
    expect(v.datos.dividendoPendiente).toEqual({ fechaEx: "2027-06-16", cobra: "NO_CUMPLE", brutoQueDejaDeCobrar: "250", brutoQuePodriaDejarDeCobrar: null });
  });
  it("venta exactamente en el equilibrio (ganancia 0): no es «bajo», no espera", () => {
    expect(veredicto(venta({ gananciaRealizada: D(0) }), U).veredicto).toBe("SI");
  });
  it("POR_VERIFICAR: no hay ESPERAR por dividendo; queda como dato con la cota", () => {
    const v = veredicto(venta({ dividendo: dividendo({ cobra: "POR_VERIFICAR", brutoQueDejaDeCobrar: null, brutoQuePodriaDejarDeCobrar: D(250) }) }), U);
    expect(v.veredicto).toBe("SI");
    expect(v.datos.dividendoPendiente).toEqual({ fechaEx: "2027-06-16", cobra: "POR_VERIFICAR", brutoQueDejaDeCobrar: null, brutoQuePodriaDejarDeCobrar: "250" });
  });
  it("la venta ya cobra (CUMPLE): sin espera y sin brutoQueDejaDeCobrar", () => {
    const v = veredicto(venta({ dividendo: dividendo({ cobra: "CUMPLE", brutoQueDejaDeCobrar: null }) }), U);
    expect(v.veredicto).toBe("SI");
    expect(v.datos.dividendoPendiente).toMatchObject({ cobra: "CUMPLE", brutoQueDejaDeCobrar: null });
  });
  it("una COMPRA nunca espera por dividendo", () => {
    expect(veredicto(entrada({ dividendo: dividendo(), gananciaRealizada: D(-100) }), U).veredicto).toBe("SI");
  });
  it("sin dividendo decretado: sin dato", () => {
    expect(veredicto(venta({ dividendo: { tipo: "SIN_DECRETO" } }), U).datos.dividendoPendiente).toBeNull();
  });
  it("EMPATE · la fecha ex le gana a la probabilidad baja", () => {
    const v = veredicto(venta({ decision: ok(0.01) }), U);
    expect(v.espera).toEqual({ tipo: "FECHA_EX", fechaEx: "2027-06-16" });
    expect(codigos(v)).toEqual(["DIVIDENDO_PENDIENTE"]);
  });
});

describe("veredicto · 5 · ESPERAR por probabilidad baja a 3 meses", () => {
  it("justo debajo del umbral: ESPERAR con PROBABILIDAD_BAJA, la probabilidad y el umbral", () => {
    const v = veredicto(entrada({ decision: ok(0.4999) }), U);
    expect(v.veredicto).toBe("ESPERAR");
    expect(v.motivos).toEqual([{ codigo: "PROBABILIDAD_BAJA", probabilidad: 0.4999, umbral: 0.5 }]);
    expect(v.espera).toBeNull();
  });
  it("igual al umbral NO es baja: SÍ", () => {
    expect(veredicto(entrada({ decision: ok(0.5) }), U).veredicto).toBe("SI");
  });
  it("justo encima del umbral: SÍ", () => {
    expect(veredicto(entrada({ decision: ok(0.5001) }), U).veredicto).toBe("SI");
  });
  it("mira solo el horizonte de 3 meses (los otros están en 0 y no cuentan)", () => {
    expect(veredicto(entrada({ decision: ok(0.9) }), U).veredicto).toBe("SI");
  });
  it("el umbral llega por parámetro: 0,9 vuelve baja una probabilidad de 0,8; 0,1 la vuelve buena", () => {
    expect(veredicto(entrada({ decision: ok(0.8) }), 0.9).veredicto).toBe("ESPERAR");
    expect(veredicto(entrada({ decision: ok(0.3) }), 0.1).veredicto).toBe("SI");
  });
  it("umbrales 0 y 1: con 0 nada es baja; con 1 todo menos 1 lo es", () => {
    expect(veredicto(entrada({ decision: ok(0) }), 0).veredicto).toBe("SI");
    expect(veredicto(entrada({ decision: ok(0.999) }), 1).veredicto).toBe("ESPERAR");
    expect(veredicto(entrada({ decision: ok(1) }), 1).veredicto).toBe("SI");
  });
  it("un umbral fuera de [0, 1], NaN o no numérico es un error de quien llama", () => {
    for (const u of [-0.1, 1.1, Number.NaN, Number.POSITIVE_INFINITY]) expect(() => veredicto(entrada(), u)).toThrow(RangeError);
  });
});

describe("veredicto · 6 · SÍ y datos", () => {
  it("sin nada que lo frene: SÍ sin motivos ni espera, con la probabilidad y el umbral en los datos", () => {
    const v = veredicto(entrada({ decision: ok(0.8) }), U);
    expect(v).toMatchObject({ veredicto: "SI", motivos: [], espera: null, datos: { probabilidad: 0.8, umbral: 0.5, dividendoPendiente: null } });
  });
  it("sin decisión (sin tarifa) la probabilidad de los datos es null", () => {
    expect(veredicto(entrada({ sinTarifa: true, decision: null }), U).datos.probabilidad).toBeNull();
  });
  it("la fecha ex sale como texto AAAA-MM-DD y el bruto como texto (serializable)", () => {
    const v = veredicto(venta({ gananciaRealizada: D(500) }), U);
    expect(() => JSON.stringify(v)).not.toThrow();
    expect(JSON.parse(JSON.stringify(v))).toEqual(v);
  });
});

describe("veredicto · regla 5 en VENTA: no aplica (decisión de producto: deciden las reglas duras, el nivel y el dividendo)", () => {
  const sinDividendo = { dividendo: { tipo: "SIN_DECRETO" } } as const;
  it("venta PERDIENDO con probabilidad baja: SÍ, nunca ESPERAR por probabilidad", () => {
    const v = veredicto(venta({ ...sinDividendo, gananciaRealizada: D(-100), decision: ok(0.01) }), U);
    expect(v).toMatchObject({ veredicto: "SI", motivos: [], espera: null });
  });
  it("venta en GANANCIA con probabilidad baja: SÍ", () => {
    const v = veredicto(venta({ ...sinDividendo, gananciaRealizada: D(500), decision: ok(0.01) }), U);
    expect(v).toMatchObject({ veredicto: "SI", motivos: [], espera: null });
  });
  it("con probabilidad 0 y umbral 1 la venta sigue en SÍ", () => {
    expect(veredicto(venta({ ...sinDividendo, decision: ok(0) }), 1).veredicto).toBe("SI");
  });
  it("la probabilidad queda como DATO de la venta (para «probabilidad histórica de que el precio a 3 m supere su costo»)", () => {
    const v = veredicto(venta({ ...sinDividendo, decision: ok(0.01) }), U);
    expect(v.datos).toMatchObject({ probabilidad: 0.01, umbral: 0.5 });
  });
  it("la referencia viaja con la probabilidad: NETO_HOY en una venta, EQUILIBRIO en una compra", () => {
    expect(veredicto(venta({ ...sinDividendo, decision: ok(0.3) }), U).datos.referencia).toBe("NETO_HOY");
    expect(veredicto(entrada({ decision: ok(0.8) }), U).datos.referencia).toBe("EQUILIBRIO");
  });
  it("sin probabilidad la referencia sigue diciendo cuál habría sido (nunca null)", () => {
    const vv = veredicto(venta({ ...sinDividendo, sinTarifa: true, decision: null }), U).datos;
    expect([vv.probabilidad, vv.referencia]).toEqual([null, "NETO_HOY"]);
    const vc = veredicto(entrada({ sinTarifa: true, decision: null }), U).datos;
    expect([vc.probabilidad, vc.referencia]).toEqual([null, "EQUILIBRIO"]);
  });
  it("la misma probabilidad en una COMPRA SÍ frena: ESPERAR con PROBABILIDAD_BAJA", () => {
    expect(veredicto(entrada({ decision: ok(0.01) }), U)).toMatchObject({ veredicto: "ESPERAR", motivos: [{ codigo: "PROBABILIDAD_BAJA" }] });
  });
  it("en la venta siguen mandando las reglas duras, el nivel y el dividendo", () => {
    expect(veredicto(venta({ ...sinDividendo, plan: MENOR, decision: ok(0.01) }), U).veredicto).toBe("NO");
    expect(veredicto(venta({ ...sinDividendo, plan: NIVEL, decision: ok(0.01) }), U).veredicto).toBe("ESPERAR");
    expect(veredicto(venta({ decision: ok(0.01) }), U).espera).toEqual({ tipo: "FECHA_EX", fechaEx: "2027-06-16" });
  });
});

describe("veredicto · plazo mínimo como dato (solo COMPRA con SÍ o ESPERAR)", () => {
  const FECHA = { estado: "FECHA", horizonteMeses: 3, fecha: "2027-09-09" } as const;
  const NINGUNO = { estado: "NO_VALE_LA_PENA", hastaMeses: 12 } as const;
  it("compra con SÍ: el plazo va en los datos", () => {
    expect(veredicto(entrada({ plazoMinimo: FECHA }), U).datos.plazoMinimo).toEqual(FECHA);
  });
  it("compra con ESPERAR (por probabilidad, por nivel): el plazo va siempre", () => {
    expect(veredicto(entrada({ plazoMinimo: FECHA, decision: ok(0.1) }), U).datos.plazoMinimo).toEqual(FECHA);
    expect(veredicto(entrada({ plazoMinimo: FECHA, plan: NIVEL }), U).datos.plazoMinimo).toEqual(FECHA);
  });
  it("«no vale la pena en 12 m» también va", () => {
    expect(veredicto(entrada({ plazoMinimo: NINGUNO }), U).datos.plazoMinimo).toEqual(NINGUNO);
  });
  it("con NO o SIN_VEREDICTO no va (null)", () => {
    expect(veredicto(entrada({ plazoMinimo: FECHA, plan: MENOR }), U).datos.plazoMinimo).toBeNull();
    expect(veredicto(entrada({ plazoMinimo: FECHA, sinTarifa: true, decision: null }), U).datos.plazoMinimo).toBeNull();
  });
  it("una venta no lleva plazo, aunque se lo pasen", () => {
    expect(veredicto(venta({ plazoMinimo: FECHA, dividendo: { tipo: "SIN_DECRETO" } }), U).datos.plazoMinimo).toBeNull();
  });
  it("sin plazo en la entrada: null", () => {
    expect(veredicto(entrada(), U).datos.plazoMinimo).toBeNull();
  });
});

describe("veredicto · dividendo con el calendario sin cubrir la ex: ninguna cifra", () => {
  const sinCalendario = dividendo({ calendarioCubreLaEx: false, cobra: "POR_VERIFICAR", brutoQueDejaDeCobrar: null, brutoQuePodriaDejarDeCobrar: D(250) });
  it("la cota no sale en los datos (null) y queda POR_VERIFICAR", () => {
    const v = veredicto(venta({ dividendo: sinCalendario }), U);
    expect(v.datos.dividendoPendiente).toEqual({ fechaEx: "2027-06-16", cobra: "POR_VERIFICAR", brutoQueDejaDeCobrar: null, brutoQuePodriaDejarDeCobrar: null });
  });
  it("aunque llegue un NO_CUMPLE con cifras, sin calendario no hay ESPERAR por dividendo ni cifras", () => {
    const v = veredicto(venta({ dividendo: dividendo({ calendarioCubreLaEx: false }) }), U);
    expect(v.espera).toBeNull();
    expect(v.datos.dividendoPendiente).toEqual({ fechaEx: "2027-06-16", cobra: "POR_VERIFICAR", brutoQueDejaDeCobrar: null, brutoQuePodriaDejarDeCobrar: null });
  });
});

describe("veredicto · salida congelada", () => {
  const profundo = (x: unknown): boolean => x === null || typeof x !== "object" || (Object.isFrozen(x) && Object.values(x).every(profundo));
  it("NO, SIN_VEREDICTO, ESPERAR (nivel, fecha ex y probabilidad) y SÍ salen congelados en todos los niveles", () => {
    const salidas = [
      veredicto(entrada({ plan: MENOR }), U), veredicto(entrada({ sinTarifa: true, decision: null }), U), veredicto(entrada({ plan: NIVEL }), U),
      veredicto(venta(), U), veredicto(entrada({ decision: ok(0.1) }), U), veredicto(venta({ gananciaRealizada: D(500) }), U),
    ];
    for (const v of salidas) expect(profundo(v)).toBe(true);
    expect(salidas.map((v) => v.veredicto)).toEqual(["NO", "SIN_VEREDICTO", "ESPERAR", "ESPERAR", "ESPERAR", "SI"]);
  });
});

describe("veredicto · inmutabilidad", () => {
  const congelar = <T>(x: T): T => {
    if (x !== null && typeof x === "object" && !Object.isFrozen(x) && !(x instanceof Prisma.Decimal) && !(x instanceof Date)) {
      Object.freeze(x);
      Object.values(x).forEach(congelar);
    }
    return x;
  };
  it("no cambia la entrada (congelada: cualquier escritura lanzaría)", () => {
    const e = congelar(venta({ plan: NIVEL, dividendo: dividendo() }));
    expect(() => veredicto(e, U)).not.toThrow();
  });
  it("la misma entrada da la misma salida, y la salida no comparte objetos con la entrada", () => {
    const e = entrada({ plan: NIVEL });
    const a = veredicto(e, U);
    const b = veredicto(e, U);
    expect(a).toEqual(b);
    expect(a.motivos).not.toBe(b.motivos);
  });
});
