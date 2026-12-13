/**
 * S5a-MIN · el mapa ÚNICO motivo → { corto, literal } del veredicto de /operar. A la vista va el motivo CORTO (6 palabras o menos) y el
 * LITERAL completo va en el primer plegado. Cada corto es verdadero por sí solo: dice menos que su literal, nunca más, y no afirma nada
 * que el sistema no haya verificado. La prueba tests/unit/operar/decision/motivos.test.ts amarra cada corto a su literal y verifica que
 * cada motivo que S4 puede producir tenga el suyo; el tipo `Record` lo exige también al compilar. Los literales son los de siempre (el del
 * NO por mínimo termina con la frase de las excepciones, sin cambios). LEGADO hasta F8 (D-039 fase 1): ya no lo usa vista.ts.
 */
import { fecha } from "../../tablero/formato";
import { pesos, porcentaje } from "./formato";
import { TEXTOS_VEREDICTO as T } from "./textos-veredicto";

export const PALABRAS_MAX_CORTO = 6;

type Ambito = "ESPECIE" | "PORTAFOLIO";
type AccionProhibe = "NO_COMPRAR" | "NO_VENDER" | "NO_TOCAR";
/** Los motivos tal como llegan en el resultado serializado de S4 (códigos y cifras en texto). */
export type MotivoLlega =
  | { readonly codigo: "MENOR_QUE_MINIMO"; readonly aplica: Ambito; readonly nivel: string }
  | { readonly codigo: "PLAN_PROHIBE"; readonly accion: AccionProhibe; readonly texto: string }
  | { readonly codigo: "REGLA_CONTRARIA_TOCADA"; readonly nivel: string }
  | { readonly codigo: "SIN_TARIFA" }
  | { readonly codigo: "SIN_CIERRES" }
  | { readonly codigo: "HISTORIA_CORTA"; readonly dias: number }
  | { readonly codigo: "NIVEL_NO_ALCANZADO"; readonly nivel: string }
  | { readonly codigo: "DIVIDENDO_PENDIENTE"; readonly fechaEx: string; readonly bruto: string; readonly diferencia: string }
  | { readonly codigo: "PROBABILIDAD_BAJA"; readonly probabilidad: number; readonly umbral: number };

export type CodigoMotivo = "SI" | MotivoLlega["codigo"];
type MotivoDe<K extends CodigoMotivo> = K extends "SI" ? void : Extract<MotivoLlega, { readonly codigo: K }>;
interface EntradaMapa<K extends CodigoMotivo> {
  readonly corto: string;
  readonly literal: (m: MotivoDe<K>) => string;
}

export const MOTIVOS: { readonly [K in CodigoMotivo]: EntradaMapa<K> } = {
  SI: { corto: "reglas con nivel y mínimo cumplidas", literal: () => T.SI_MOTIVO },
  MENOR_QUE_MINIMO: { corto: "orden bajo el mínimo del plan", literal: (m) => T.minimoMenor(m.aplica, pesos(m.nivel)) },
  PLAN_PROHIBE: { corto: "su plan prohíbe esta operación", literal: (m) => T.mPlanProhibe(m.accion, m.texto) },
  REGLA_CONTRARIA_TOCADA: { corto: "precio toca regla contraria del plan", literal: (m) => T.mReglaContraria(pesos(m.nivel)) },
  SIN_TARIFA: { corto: "falta la tarifa de comisión", literal: () => T.M_SIN_TARIFA },
  HISTORIA_CORTA: { corto: "historia de cierres insuficiente", literal: (m) => T.historiaCorta(m.dias) },
  SIN_CIERRES: { corto: "especie sin cierres guardados", literal: () => T.M_SIN_CIERRES },
  NIVEL_NO_ALCANZADO: { corto: "nivel de su regla no alcanzado", literal: (m) => T.mNivelNoAlcanzado(pesos(m.nivel)) },
  DIVIDENDO_PENDIENTE: { corto: "dividendo pendiente cubre diferencia bajo equilibrio", literal: (m) => T.mDividendo(fecha(m.fechaEx), pesos(m.bruto), pesos(m.diferencia)) },
  PROBABILIDAD_BAJA: { corto: "probabilidad a 3 meses bajo umbral", literal: (m) => T.mProbabilidadBaja(porcentaje(m.probabilidad), porcentaje(m.umbral)) },
};

/** El corto de un motivo (o el del SÍ). */
export const cortoDe = (m: MotivoLlega | "SI"): string => MOTIVOS[m === "SI" ? "SI" : m.codigo].corto;

/** Un motivo que el `switch` de `literalDe` no cubre: el compilador lo marca (`never`) y, si llegara uno en ejecución, falla en voz alta en vez de callar. */
function motivoSinLiteral(m: never): never {
  throw new RangeError(`Motivo sin literal: ${JSON.stringify(m)}`);
}

/** El literal completo de un motivo, con sus cifras ya escritas. El `switch` es exhaustivo: un código nuevo en MotivoLlega no compila sin su caso. */
export function literalDe(m: MotivoLlega): string {
  switch (m.codigo) {
    case "MENOR_QUE_MINIMO": return MOTIVOS.MENOR_QUE_MINIMO.literal(m);
    case "PLAN_PROHIBE": return MOTIVOS.PLAN_PROHIBE.literal(m);
    case "REGLA_CONTRARIA_TOCADA": return MOTIVOS.REGLA_CONTRARIA_TOCADA.literal(m);
    case "SIN_TARIFA": return MOTIVOS.SIN_TARIFA.literal(m);
    case "SIN_CIERRES": return MOTIVOS.SIN_CIERRES.literal(m);
    case "HISTORIA_CORTA": return MOTIVOS.HISTORIA_CORTA.literal(m);
    case "NIVEL_NO_ALCANZADO": return MOTIVOS.NIVEL_NO_ALCANZADO.literal(m);
    case "DIVIDENDO_PENDIENTE": return MOTIVOS.DIVIDENDO_PENDIENTE.literal(m);
    case "PROBABILIDAD_BAJA": return MOTIVOS.PROBABILIDAD_BAJA.literal(m);
    default: return motivoSinLiteral(m);
  }
}
