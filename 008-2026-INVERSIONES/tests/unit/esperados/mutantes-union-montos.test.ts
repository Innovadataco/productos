// INV-SPEC-18 · F4 · ROJO · matriz de mutantes de las tres reglas de montos de la unión (arreglo del ALTO-1): cada sub-comparación de PESOS_INCOHERENTE, TRM_INCOHERENTE y
// RETENCION_INCOHERENTE se controla por dos caminos, como en mutantes-union.test.ts:
//   1) MUTACIÓN del MODELO de referencia (apoyo-montos-referencia.ts, que corre hoy y es verde): quitar la sub-comparación, o cambiarla por una variante plausible (redondear hacia abajo,
//      exigir el mismo día, exigir retención nula si y solo si la tasa es nula…) deja de dar el resultado esperado en el caso de la tabla que la ejercita. Es decir, el caso MATA la mutación.
//   2) El código REAL (rojo hoy, porque la regla aún no existe): da el resultado esperado en ese mismo caso.
// Los mutantes sobre el TEXTO de src/esperados/union.ts (quitar cada regla, el orden de las reglas y de los códigos) están en union-mutada.test.ts. Solo datos ficticios.
import { describe, expect, it } from "vitest";
import {
  CASOS_DE_MOTIVO, CASOS_FELICES_DE_MONTOS, cargarUnion, modeloUnion, unirEntrada, type CasoDeMotivo, type CasoFeliz, type EntradaUnion, type ReglaQuitable, type ResultadoUnion,
} from "./apoyo-union";
import { MUTACIONES_DE_MONTOS, type MutacionDeMontos, type MotivoDeMontos } from "./apoyo-montos-referencia";

type Quitable = MutacionDeMontos | MotivoDeMontos;

interface Mutante {
  readonly quitar: Quitable;
  /** El caso de la tabla que debe notarlo: un caso de motivo (da SOLO ese código) o un caso feliz (se une). */
  readonly caso: { readonly de: "motivo"; readonly motivo: MotivoDeMontos; readonly nombre: string } | { readonly de: "feliz"; readonly nombre: string };
}

const motivo = (m: MotivoDeMontos, nombre: string): Mutante["caso"] => ({ de: "motivo", motivo: m, nombre });
const feliz = (nombre: string): Mutante["caso"] => ({ de: "feliz", nombre });

const MUTANTES: readonly Mutante[] = [
  // Familias enteras
  { quitar: "PESOS_INCOHERENTE", caso: motivo("PESOS_INCOHERENTE", "COP: el escenario del hallazgo") },
  { quitar: "TRM_INCOHERENTE", caso: motivo("TRM_INCOHERENTE", "USD: trmValor que no es el oficial de su día") },
  { quitar: "RETENCION_INCOHERENTE", caso: motivo("RETENCION_INCOHERENTE", "SIN_DATO con tasa") },
  // PESOS
  { quitar: "BRUTO_COP_NO_SE_CRUZA", caso: motivo("PESOS_INCOHERENTE", "COP: brutoCop 0,01 de más") },
  { quitar: "NETO_COP_NO_SE_CRUZA", caso: motivo("PESOS_INCOHERENTE", "COP: netoCop 0,01 de más sin retención") },
  { quitar: "NETO_IGNORA_RETENCION", caso: feliz("COP con retención aprendida (1750") },
  { quitar: "BRUTO_COP_REDONDEA_ABAJO", caso: feliz("COP: mitad de centavo 12,345") },
  { quitar: "SIN_TRM_NO_EXIGE_NULOS", caso: motivo("PESOS_INCOHERENTE", "USD sin TRM: brutoCop y netoCop no nulos") },
  // TRM
  { quitar: "TRM_NO_SE_CRUZA_CON_LA_OFICIAL", caso: motivo("TRM_INCOHERENTE", "USD: trmValor 0,000001 por encima del oficial") },
  { quitar: "NO_PROVISIONAL_SIN_COBERTURA", caso: motivo("TRM_INCOHERENTE", "USD: provisional=false con una vigencia que terminó el día antes del pago") },
  { quitar: "NO_PROVISIONAL_EXIGE_MISMO_DIA", caso: feliz("USD no provisional: pago domingo") },
  { quitar: "PROVISIONAL_SE_RECHAZA", caso: feliz("USD provisional: la TRM de otro día") },
  { quitar: "SIN_TRM_NO_EXIGE_PROVISIONAL", caso: motivo("TRM_INCOHERENTE", "USD sin TRM: provisional=false") },
  { quitar: "COP_NO_EXIGE_SIN_TRM", caso: motivo("TRM_INCOHERENTE", "COP: trmValor no nulo") },
  // RETENCION
  { quitar: "SIN_DATO_CON_TASA_PASA", caso: motivo("RETENCION_INCOHERENTE", "SIN_DATO con tasa y retencionCop de esa tasa") },
  { quitar: "TASA_NULA_CON_ORIGEN_PASA", caso: motivo("RETENCION_INCOHERENTE", "APRENDIDA con tasa nula") },
  { quitar: "RETENCION_COP_NO_SE_CRUZA", caso: motivo("RETENCION_INCOHERENTE", "retencionCop 0,01 de más (neto coherente con la guardada)") },
  { quitar: "RETENCION_COP_REDONDEA_ABAJO", caso: motivo("RETENCION_INCOHERENTE", "retención en la mitad exacta") },
  { quitar: "RETENCION_NULA_SI_Y_SOLO_SI_TASA_NULA", caso: feliz("USD sin TRM con retención aprendida") },
];

const buscarMotivo = (m: MotivoDeMontos, nombre: string): CasoDeMotivo => {
  const c = CASOS_DE_MOTIVO.find((x) => x.motivo === m && x.nombre.startsWith(nombre));
  if (c === undefined) throw new Error(`falta el caso de ${m}: ${nombre}`);
  return c;
};
const buscarFeliz = (nombre: string): CasoFeliz => {
  const c = CASOS_FELICES_DE_MONTOS.find((x) => x.nombre.startsWith(nombre));
  if (c === undefined) throw new Error(`falta el caso feliz: ${nombre}`);
  return c;
};

/** La entrada del caso y el predicado de lo esperado. */
function resolver(m: Mutante): { readonly entrada: EntradaUnion; readonly esLoEsperado: (r: ResultadoUnion) => boolean } {
  if (m.caso.de === "feliz") {
    const c = buscarFeliz(m.caso.nombre);
    return { entrada: c.armar(), esLoEsperado: (r) => r.unidos.length === 1 && r.descartados.length === 0 };
  }
  const codigo = m.caso.motivo;
  return { entrada: buscarMotivo(codigo, m.caso.nombre).armar(), esLoEsperado: (r) => r.unidos.length === 0 && r.descartados.length === 1 && r.descartados[0] === codigo };
}

const modelo = (e: EntradaUnion, quitar: ReadonlySet<ReglaQuitable> = new Set()): ResultadoUnion => modeloUnion(e.esperados, e.decretos, e.hoy, quitar, e.trmOficial);
const NOMBRES = MUTANTES.map((m) => [`${m.quitar} → ${m.caso.nombre}`, m] as const);

describe("la tabla de mutantes de los montos", () => {
  it("cubre las tres familias y cada mutación fina del modelo (ninguna queda sin caso)", () => {
    const quitadas = new Set(MUTANTES.map((m) => m.quitar));
    for (const f of ["PESOS_INCOHERENTE", "TRM_INCOHERENTE", "RETENCION_INCOHERENTE"] as const) expect(quitadas.has(f), f).toBe(true);
    for (const x of MUTACIONES_DE_MONTOS) expect(quitadas.has(x), x).toBe(true);
    expect(MUTANTES.length).toBe(MUTACIONES_DE_MONTOS.length + 3);
  });

  it("los casos nombrados existen", () => {
    for (const m of MUTANTES) expect(() => resolver(m), m.quitar).not.toThrow();
  });
});

describe("MUTACIÓN del modelo: el caso de la tabla lo mata", () => {
  it.each(NOMBRES)("%s", (_nombre, m) => {
    const { entrada, esLoEsperado } = resolver(m);
    expect(esLoEsperado(modelo(entrada)), "el modelo sin mutar cumple el caso").toBe(true);
    expect(esLoEsperado(modelo(entrada, new Set<ReglaQuitable>([m.quitar]))), "el modelo mutado ya no lo cumple: el caso mata la mutación").toBe(false);
  });

  it("toda la tabla de casos (de motivo y felices) la cumple el modelo sin mutar", () => {
    for (const c of CASOS_DE_MOTIVO.filter((x) => /_INCOHERENTE$/.test(x.motivo) && x.motivo !== "MONTO_INCOHERENTE")) {
      const e = c.armar();
      expect(modelo(e).descartados, `${c.motivo} · ${c.nombre}`).toEqual([c.motivo]);
    }
    for (const c of CASOS_FELICES_DE_MONTOS) {
      const e = c.armar();
      const r = modelo(e);
      expect([r.unidos.length, r.descartados], c.nombre).toEqual([1, []]);
    }
  });

  it("cada mutación del modelo cambia el resultado de AL MENOS un caso de la tabla, y los demás casos del mismo motivo no se confunden de código", () => {
    const todos: readonly (readonly [string, EntradaUnion, (r: ResultadoUnion) => boolean])[] = [
      ...CASOS_DE_MOTIVO.filter((c) => /^(PESOS|TRM|RETENCION)_INCOHERENTE$/.test(c.motivo)).map((c) => [`${c.motivo} · ${c.nombre}`, c.armar(), (r: ResultadoUnion) => r.descartados.length === 1 && r.descartados[0] === c.motivo] as const),
      ...CASOS_FELICES_DE_MONTOS.map((c) => [`FELIZ · ${c.nombre}`, c.armar(), (r: ResultadoUnion) => r.unidos.length === 1 && r.descartados.length === 0] as const),
    ];
    for (const m of MUTANTES) {
      const muertos = todos.filter(([, e, ok]) => !ok(modelo(e, new Set<ReglaQuitable>([m.quitar]))));
      expect(muertos.length, `${m.quitar} sobrevive: ningún caso lo detecta`).toBeGreaterThan(0);
    }
  });
});

describe("el código REAL da el resultado esperado en cada caso de la tabla de mutantes", () => {
  it.each(NOMBRES)("%s", async (_nombre, m) => {
    const { entrada, esLoEsperado } = resolver(m);
    expect(esLoEsperado(unirEntrada(await cargarUnion(), entrada))).toBe(true);
  });
});
