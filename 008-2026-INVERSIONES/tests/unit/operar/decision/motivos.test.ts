// S5a-MIN · el mapa ÚNICO motivo → { corto, literal } del veredicto (src/app/operar/decision/motivos.ts). A la vista va el motivo CORTO
// (6 palabras o menos) y el literal completo va en el primer plegado. Cada corto debe ser VERDADERO por sí solo: esta prueba lo amarra a su
// literal (el literal afirma lo que el corto dice) y verifica que cada motivo que puede salir del veredicto tenga su corto. Datos inventados.
// D-039 fase 1: el módulo queda SIN USO hasta F8 (la pantalla ya no pinta el veredicto ni calcularTodo lo produce); su candado se conserva con motivos escritos a mano.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { MOTIVOS, PALABRAS_MAX_CORTO, cortoDe, literalDe, type CodigoMotivo, type MotivoLlega } from "@/app/operar/decision/motivos";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "src");
const SI_LITERAL = "Las reglas de su plan que el sistema mide (niveles y mínimo por orden) no lo impiden y los cálculos están completos. Las reglas sin nivel no se evalúan.";
const EXCEPCIONES = "El sistema no lee las excepciones que su plan pueda anotar; si esta orden es una de ellas, este NO no la considera.";

const SIN_LITERAL_SI = "SI" as const;

/** Un motivo de ejemplo para cada código que puede salir (y el SÍ, que lleva el suyo), con cifras ficticias. */
const MOTIVO: Readonly<Record<CodigoMotivo, MotivoLlega | typeof SIN_LITERAL_SI>> = {
  SI: SIN_LITERAL_SI,
  MENOR_QUE_MINIMO: { codigo: "MENOR_QUE_MINIMO", aplica: "PORTAFOLIO", nivel: "987654" },
  PLAN_PROHIBE: { codigo: "PLAN_PROHIBE", accion: "NO_COMPRAR", texto: "FICTICIA-A: no comprar más" },
  REGLA_CONTRARIA_TOCADA: { codigo: "REGLA_CONTRARIA_TOCADA", nivel: "1000" },
  SIN_TARIFA: { codigo: "SIN_TARIFA" },
  HISTORIA_CORTA: { codigo: "HISTORIA_CORTA", dias: 30 },
  SIN_CIERRES: { codigo: "SIN_CIERRES" },
  NIVEL_NO_ALCANZADO: { codigo: "NIVEL_NO_ALCANZADO", nivel: "1500" },
  DIVIDENDO_PENDIENTE: { codigo: "DIVIDENDO_PENDIENTE", fechaEx: "2027-06-16", bruto: "92.5", diferencia: "50" },
  PROBABILIDAD_BAJA: { codigo: "PROBABILIDAD_BAJA", probabilidad: 0.32, umbral: 0.5 },
};
const literal = (c: CodigoMotivo): string => { const m = MOTIVO[c]; return m === SIN_LITERAL_SI ? MOTIVOS.SI.literal() : literalDe(m); };
const corto = (c: CodigoMotivo): string => cortoDe(MOTIVO[c] === SIN_LITERAL_SI ? "SI" : (MOTIVO[c] as MotivoLlega));

/** Lo que el LITERAL de cada motivo afirma y que el corto dice por sí solo: si el literal deja de decirlo, el corto sería falso. */
const LO_QUE_DICE: Readonly<Record<CodigoMotivo, RegExp>> = {
  SI: /Las reglas de su plan que el sistema mide \(niveles y mínimo por orden\) no lo impiden/,
  MENOR_QUE_MINIMO: /por debajo del mínimo por orden de su plan/,
  PLAN_PROHIBE: /Su plan no permite comprar esta especie: «FICTICIA-A: no comprar más»/,
  REGLA_CONTRARIA_TOCADA: /toca el nivel de una regla de su plan con la acción contraria/,
  SIN_TARIFA: /Falta la tarifa de comisión/,
  HISTORIA_CORTA: /historia de cierres es corta/,
  SIN_CIERRES: /no tiene cierres guardados/,
  NIVEL_NO_ALCANZADO: /no llega al nivel de su regla/,
  DIVIDENDO_PENDIENTE: /dividendo de .* brutos, que cubre la diferencia/,
  PROBABILIDAD_BAJA: /por debajo del umbral/,
};

const codigos = Object.keys(MOTIVO) as CodigoMotivo[];
const palabras = (t: string): string[] => t.trim().split(/\s+/);

describe("el mapa de motivos · cobertura", () => {
  it("tiene un corto por cada motivo que el veredicto puede producir (el tipo del fuente de S4) y por el SÍ, ni uno más", () => {
    const fuente = readFileSync(join(RAIZ, "operar", "decision", "veredicto.ts"), "utf8");
    const delVeredicto = [...fuente.matchAll(/readonly codigo: "([A-Z_]+)"/g)].map((x) => x[1]!);
    expect(delVeredicto.length).toBeGreaterThanOrEqual(8);
    expect(Object.keys(MOTIVOS).sort()).toEqual([...new Set(delVeredicto), "SI"].sort());
  });
  it("cada motivo del mapa tiene su ejemplo (la prueba no se queda sin probar un motivo)", () => {
    expect(codigos.sort()).toEqual(Object.keys(MOTIVOS).sort());
    for (const c of codigos) expect(MOTIVO[c] === SIN_LITERAL_SI ? "SI" : (MOTIVO[c] as MotivoLlega).codigo, c).toBe(c);
  });
});

describe("el mapa de motivos · el corto", () => {
  it(`cada corto tiene ${PALABRAS_MAX_CORTO} palabras o menos, es texto y no se repite`, () => {
    const cortos = codigos.map((c) => MOTIVOS[c].corto);
    for (const t of cortos) {
      expect(t.trim().length).toBeGreaterThan(0);
      expect(palabras(t).length, t).toBeLessThanOrEqual(PALABRAS_MAX_CORTO);
    }
    expect(new Set(cortos).size).toBe(cortos.length);
  });
  it("el ejemplo de la orden: el NO por mínimo dice «orden bajo el mínimo del plan»", () => {
    expect(MOTIVOS.MENOR_QUE_MINIMO.corto).toBe("orden bajo el mínimo del plan");
  });
  it("el corto del mapa y su literal completo, amarrados para cada motivo", () => {
    for (const c of codigos) {
      expect(corto(c), c).toBe(MOTIVOS[c].corto);
      expect(literal(c), c).toMatch(LO_QUE_DICE[c]);
    }
  });
});

describe("el mapa de motivos · el literal NO cambia", () => {
  it("el NO por mínimo termina con la frase de las excepciones, palabra por palabra", () => {
    const l = literal("MENOR_QUE_MINIMO");
    expect(l).toMatch(/por debajo del mínimo por orden de su plan \(del portafolio\): \$ 987\.654\./);
    expect(l.endsWith(` ${EXCEPCIONES}`)).toBe(true);
  });
  it("los literales de los demás motivos siguen siendo los de siempre", () => {
    expect(literal("SI")).toBe(SI_LITERAL);
    expect(literal("SIN_TARIFA")).toBe("Falta la tarifa de comisión.");
    expect(literal("SIN_CIERRES")).toBe("La especie no tiene cierres guardados.");
    expect(literal("HISTORIA_CORTA")).toBe("La historia de cierres es corta (30 días): no alcanza para calcular la probabilidad.");
    expect(literal("NIVEL_NO_ALCANZADO")).toBe("El precio límite no llega al nivel de su regla: $ 1.500.");
    expect(literal("REGLA_CONTRARIA_TOCADA")).toBe("El precio toca el nivel de una regla de su plan con la acción contraria ($ 1.000).");
    expect(literal("DIVIDENDO_PENDIENTE")).toMatch(/^Vender antes de la fecha ex 16-jun-2027 deja de cobrar un dividendo de \$ 92,5 brutos, que cubre la diferencia de \$ 50/);
    expect(literal("PROBABILIDAD_BAJA")).toMatch(/^La probabilidad de superar el equilibrio a 3 meses es .*, por debajo del umbral de 50 %\.$/);
  });
});

describe("el mapa de motivos · S5a-REV · el SÍ no afirma más de lo que el sistema mide", () => {
  const AFIRMA_DE_MAS = /ninguna regla|cumple lo que su plan dice/i;
  it("el corto del SÍ es «reglas con nivel y mínimo cumplidas» y el literal dice qué se mide y que las reglas sin nivel no se evalúan", () => {
    expect(MOTIVOS.SI.corto).toBe("reglas con nivel y mínimo cumplidas");
    expect(MOTIVOS.SI.literal()).toBe(SI_LITERAL);
    expect(palabras(MOTIVOS.SI.corto).length).toBeLessThanOrEqual(PALABRAS_MAX_CORTO);
    expect(literal("SI")).toMatch(/Las reglas sin nivel no se evalúan\./);
  });
  it("ni el corto ni el literal del SÍ afirman «ninguna regla» ni «cumple lo que su plan dice» (con control positivo)", () => {
    for (const t of [MOTIVOS.SI.corto, literal("SI")]) expect(t).not.toMatch(AFIRMA_DE_MAS);
    expect("Ninguna regla lo impide").toMatch(AFIRMA_DE_MAS);
  });
  it("el literal del NO por mínimo NO cambia", () => {
    expect(literal("MENOR_QUE_MINIMO")).toBe(`La orden queda por debajo del mínimo por orden de su plan (del portafolio): $ 987.654. ${EXCEPCIONES}`);
  });
});

describe("el mapa de motivos · S5a-REV · los cortos de nivel y de dividendo son precisos", () => {
  it("el del nivel dice de qué nivel habla y el del dividendo, qué cubre y contra qué", () => {
    expect(MOTIVOS.NIVEL_NO_ALCANZADO.corto).toBe("nivel de su regla no alcanzado");
    expect(MOTIVOS.DIVIDENDO_PENDIENTE.corto).toBe("dividendo pendiente cubre diferencia bajo equilibrio");
  });
  it("siguen en 6 palabras o menos y cada uno es verdadero frente a su literal", () => {
    for (const c of ["NIVEL_NO_ALCANZADO", "DIVIDENDO_PENDIENTE"] as const) expect(palabras(MOTIVOS[c].corto).length, c).toBeLessThanOrEqual(PALABRAS_MAX_CORTO);
    expect(literal("NIVEL_NO_ALCANZADO")).toMatch(/no llega al nivel de su regla/);
    expect(literal("DIVIDENDO_PENDIENTE")).toMatch(/cubre la diferencia de .* bajo el equilibrio/);
  });
});
