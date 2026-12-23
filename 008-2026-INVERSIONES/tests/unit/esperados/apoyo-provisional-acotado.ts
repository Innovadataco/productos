// Apoyo de las pruebas del provisional acotado (INV-SPEC-18 · F4 · BAJO-1, fase ROJO). No es una prueba (no termina en .test.ts). SOLO datos ficticios.
// Contrato del VERDE (aprobado por Fábrica Inv): en la rama USD con provisional=true y trmDesde, la unión descarta con TRM_INCOHERENTE si NO se cumple a la vez
//   (1) diaIso(trmDesde) ≤ día de pago y (2) la vigencia oficial de ese desde tiene hasta < día de pago (hasta nulo = abierta = cubre = se descarta).
// Contiene: la tabla de CASOS (la usan union-provisional-acotado.test.ts y union-montos-mutados.test.ts), cómo se arma cada entrada y el MODELO del código verde esperado con interruptores
// por mutación (como apoyo-montos-referencia.ts: la regla aún no existe en union.ts, así que los mutantes se aplican sobre el modelo).
import type { Prisma } from "@prisma/client";
import type { EsperadoGuardado } from "@/esperados/planificar";
import type { TrmLeida } from "@/esperados/tipos";
import { D, dia, trmAnterior } from "./apoyo";
import { diaDe } from "./apoyo-montos-referencia";
import { trmAbierta } from "./apoyo-trm-abierta";
import { HOY, RETENCION_8, SIN_RETENCION_ESTIMADA, decretoUsd, decretos, esperadoConMontos, trmOficialDe, type EntradaUnion, type TrmOficial } from "./apoyo-union";

export interface CasoProvisional {
  readonly nombre: string;
  /** Día de pago del decreto en dólares (por omisión, el viernes 17-mar-2028). */
  readonly pago?: string;
  /** El `desde` de la TRM que el esperado dice haber usado (siempre provisional: esDelDia=false). */
  readonly desde: string;
  /** `hasta` de la vigencia oficial de ese desde; null = vigencia abierta. */
  readonly hasta: string | null;
  readonly valorGuardado: string;
  readonly valorOficial: string;
  readonly retencion?: typeof SIN_RETENCION_ESTIMADA;
  /** ¿Se une? (el contrato del verde). */
  readonly une: boolean;
}

const caso = (nombre: string, desde: string, hasta: string | null, valor: string, une: boolean, resto: Partial<CasoProvisional> = {}): CasoProvisional =>
  ({ nombre, desde, hasta, valorGuardado: valor, valorOficial: valor, une, ...resto });

/** Provisionales legítimos: trmDesde ≤ pago y hasta < pago. Deben seguir uniéndose. */
export const LEGITIMOS: readonly CasoProvisional[] = [
  caso("(d) BORDE hasta = pago − 1: la vigencia termina el día antes del pago (15 al 16, pago el 17)", "2028-03-15", "2028-03-16", "3999.5", true),
  caso("(d) BORDE hasta = pago − 1 con una vigencia de un solo día (16 al 16)", "2028-03-16", "2028-03-16", "3999.7", true),
  caso("(d) una vigencia lejana y ya terminada (1 al 2 de marzo)", "2028-03-01", "2028-03-02", "3900.5", true),
  caso("(d) pago un domingo (19) con la TRM del viernes que rigió hasta el sábado (17 al 18): hasta = pago − 1", "2028-03-17", "2028-03-18", "4000.123457", true, { pago: "2028-03-19" }),
  caso("(d) pago futuro (25) con la última TRM que ya empezó (20 al 22), que no llega al pago", "2028-03-20", "2028-03-22", "4002.5", true, { pago: "2028-03-25" }),
  caso("(d) pago futuro (24) con una TRM ya vieja (9 al 10)", "2028-03-09", "2028-03-10", "3999.5", true, { pago: "2028-03-24" }),
  caso("(d) con retención aprendida: los pesos y la retención son los del cálculo", "2028-03-15", "2028-03-16", "3999.5", true, { retencion: RETENCION_8 }),
];

/** Lo que el contrato descarta con TRM_INCOHERENTE (y los controles que ya se descartaban). */
export const DESCARTADOS: readonly CasoProvisional[] = [
  // (a) la TRM empieza después del pago
  caso("(a) BORDE desde = pago + 1: la TRM empieza el día siguiente al pago (18 al 20, pago el 17)", "2028-03-18", "2028-03-20", "4001.5", false),
  caso("(a) la TRM empieza varios días después del pago (20 al 24)", "2028-03-20", "2028-03-24", "4003.5", false),
  caso("(a) vigencia mal formada: hasta antes del desde (desde el 20, hasta el 10): el desde posterior al pago basta para descartar", "2028-03-20", "2028-03-10", "4003.5", false),
  caso("(a) la TRM empieza después del pago y es abierta", "2028-03-18", null, "4001.5", false),
  caso("(a) pago un domingo (19) y la TRM del lunes siguiente (20 al 24)", "2028-03-20", "2028-03-24", "4003.5", false, { pago: "2028-03-19" }),
  // (b) la vigencia cubre el pago
  caso("(b) BORDE hasta = pago: la vigencia termina el mismo día del pago (10 al 17)", "2028-03-10", "2028-03-17", "3990.5", false),
  caso("(b) la vigencia pasa del pago (10 al 20)", "2028-03-10", "2028-03-20", "3990.5", false),
  caso("(b) BORDE desde = pago con hasta ≥ pago: la TRM del día de pago (17 al 20) marcada provisional", "2028-03-17", "2028-03-20", "4000.123457", false),
  caso("(b) BORDE desde = pago = hasta: la vigencia de un solo día, el del pago (17 al 17)", "2028-03-17", "2028-03-17", "4000.123457", false),
  caso("(b) pago un domingo (19) con la TRM del sábado al lunes (18 al 20) marcada provisional", "2028-03-18", "2028-03-20", "4001.5", false, { pago: "2028-03-19" }),
  caso("(b) con retención aprendida, la TRM que cubre el pago sigue descartada", "2028-03-17", "2028-03-20", "4000.123457", false, { retencion: RETENCION_8 }),
  // (c) vigencia abierta
  caso("(c) vigencia abierta desde el 10 (cubre el pago): no puede ser provisional", "2028-03-10", null, "3990.5", false),
  caso("(c) vigencia abierta desde el día del pago", "2028-03-17", null, "4000.123457", false),
  caso("(c) vigencia abierta lejana (desde el 1)", "2028-03-01", null, "3900.5", false),
  // control
  caso("(control) la ventana es legítima pero el valor guardado no es el oficial (3999.6 vs 3999.5)", "2028-03-15", "2028-03-16", "3999.5", false, { valorGuardado: "3999.6" }),
];

export const CASOS: readonly CasoProvisional[] = [...LEGITIMOS, ...DESCARTADOS];

export const casoDe = (inicio: string): CasoProvisional => {
  const c = CASOS.find((x) => x.nombre.startsWith(inicio));
  if (c === undefined) throw new Error(`no hay caso que empiece por «${inicio}»`);
  return c;
};

// ───────────── Armado de la entrada ─────────────

export function oficialDe(c: CasoProvisional): TrmOficial {
  return c.hasta === null ? trmAbierta(c.desde, D(c.valorOficial)) : trmOficialDe([c.desde, c.hasta, c.valorOficial]);
}

/** El esperado, coherente en pesos con la TRM que dice (provisional=true), contra su decreto en dólares y la vigencia oficial del caso. */
export function entradaProvisional(c: CasoProvisional): EntradaUnion {
  const d = decretoUsd(c.pago === undefined ? {} : { fechaPago: dia(c.pago) });
  const trm: TrmLeida = trmAnterior(c.valorGuardado, dia(c.desde));
  return { esperados: [esperadoConMontos(d, trm, c.retencion ?? SIN_RETENCION_ESTIMADA)], decretos: decretos([d]), hoy: HOY, trmOficial: oficialDe(c) };
}

// ───────────── El modelo del código verde esperado y sus mutaciones ─────────────

type Vigencia = { readonly valor: Prisma.Decimal; readonly hasta: Date | null };
type OficialModelo = ReadonlyMap<string, Vigencia>;

/**
 * VALOR_NO_SE_CRUZA: el valor guardado no se compara con el oficial · SIN_DESDE_ANTES_DEL_PAGO: «quitar desde ≤ pago» · SIN_HASTA_ANTES_DEL_PAGO: «quitar hasta < pago» (un hasta con fecha ya no se compara;
 * el nulo sigue descartando) · ABIERTA_ACEPTA: «hasta nulo acepta» · SIN_COBERTURA: se quitan (b) y (c) a la vez (es el código de HOY) · HASTA_IGUAL_PASA: hasta = pago no cubre (≤ en vez de <) ·
 * LIMITE_ES_HOY: se compara hasta con `hoy` y no con el pago · SOLO_MISMO_DIA_DE_PAGO: se exige desde = pago (la lectura equivocada «TRM del mismo día»).
 */
export type MutacionProvisional =
  | "VALOR_NO_SE_CRUZA" | "SIN_DESDE_ANTES_DEL_PAGO" | "SIN_HASTA_ANTES_DEL_PAGO" | "ABIERTA_ACEPTA" | "SIN_COBERTURA" | "HASTA_IGUAL_PASA" | "LIMITE_ES_HOY" | "SOLO_MISMO_DIA_DE_PAGO";
export const MUTACIONES_PROVISIONAL: readonly MutacionProvisional[] = [
  "VALOR_NO_SE_CRUZA", "SIN_DESDE_ANTES_DEL_PAGO", "SIN_HASTA_ANTES_DEL_PAGO", "ABIERTA_ACEPTA", "SIN_COBERTURA", "HASTA_IGUAL_PASA", "LIMITE_ES_HOY", "SOLO_MISMO_DIA_DE_PAGO",
];

/** El veredicto del verde esperado para la rama provisional=true: true si el esperado es un provisional coherente con la TRM oficial. */
export function provisionalCoherente(e: EsperadoGuardado, oficial: OficialModelo, hoy: Date, mut: ReadonlySet<MutacionProvisional> = new Set()): boolean {
  if (e.trmDesde === null || e.trmValor === null) return false;
  const vigencia = oficial.get(diaDe(e.trmDesde));
  if (vigencia === undefined) return false;
  if (!mut.has("VALOR_NO_SE_CRUZA") && !vigencia.valor.eq(e.trmValor)) return false;
  const pago = diaDe(e.fechaPago);
  const desde = diaDe(e.trmDesde);
  if (mut.has("SOLO_MISMO_DIA_DE_PAGO")) return desde === pago;
  if (!mut.has("SIN_DESDE_ANTES_DEL_PAGO") && desde > pago) return false;
  if (mut.has("SIN_COBERTURA")) return true;
  if (vigencia.hasta === null) return mut.has("ABIERTA_ACEPTA");
  if (mut.has("SIN_HASTA_ANTES_DEL_PAGO")) return true;
  const limite = mut.has("LIMITE_ES_HOY") ? diaDe(hoy) : pago;
  return mut.has("HASTA_IGUAL_PASA") ? diaDe(vigencia.hasta) <= limite : diaDe(vigencia.hasta) < limite;
}

/** Los casos cuyo veredicto del modelo (con las mutaciones dadas) no es el del contrato. Sin mutaciones debe ser []. */
export function desacuerdosProvisional(mut: ReadonlySet<MutacionProvisional>): string[] {
  return CASOS.filter((c) => {
    const entrada = entradaProvisional(c);
    return provisionalCoherente(entrada.esperados[0]!, oficialDe(c) as unknown as OficialModelo, entrada.hoy, mut) !== c.une;
  }).map((c) => c.nombre);
}
