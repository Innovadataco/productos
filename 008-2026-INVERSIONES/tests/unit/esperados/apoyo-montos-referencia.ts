// Apoyo de las pruebas de los montos de la unión (INV-SPEC-18 · F4, arreglo de seguridad ALTO-1, fase ROJO). No es una prueba (no termina en .test.ts). SOLO datos ficticios.
// Contiene: el contrato de la TRM oficial que recibe `unirConDecreto` (los tipos se copian aquí: tsc no depende de un módulo que aún no existe), la lógica de REFERENCIA de los
// montos (escrita con las primitivas de src/esperados/montos.ts, SIN depender de calculo.ts: lo que el verde reutiliza de calculo.ts se compara contra esto) y el MODELO de las tres
// reglas nuevas con interruptores por mutación (lo usan apoyo-union.ts y mutantes-union-montos.test.ts).
import { Prisma } from "@prisma/client";
import { aCentavos, deCantidad, multiplicar, restar } from "@/esperados/montos";
import type { EsperadoGuardado } from "@/esperados/planificar";
import type { DecretoDeEsperado, RetencionEstimada, TrmLeida } from "@/esperados/tipos";

type Decimal = Prisma.Decimal;

// ───────────── El contrato de la TRM oficial ─────────────

/** Una vigencia OFICIAL de la TRM (valor_serie_oficial vigente): su valor y hasta cuándo rige. La llave del mapa es su `desde` como AAAA-MM-DD (diaIso). */
export interface VigenciaTrm {
  readonly valor: Decimal;
  readonly hasta: Date;
}
export type TrmOficial = ReadonlyMap<string, VigenciaTrm>;

/** AAAA-MM-DD de una fecha de negocio (medianoche UTC). */
export const diaDe = (f: Date): string => f.toISOString().slice(0, 10);

/** Un mapa de TRM oficial: [desde, hasta, valor] ficticios. */
export const trmOficialDe = (...vigencias: readonly (readonly [desde: string, hasta: string, valor: string])[]): TrmOficial =>
  new Map(vigencias.map(([desde, hasta, valor]) => [desde, { valor: new Prisma.Decimal(valor), hasta: new Date(`${hasta}T00:00:00Z`) }] as const));

// ───────────── La lógica de referencia (lo que calcularEsperado calcula, escrito aparte) ─────────────

export interface MontosReferencia {
  readonly brutoCop: Decimal | null;
  readonly retencionCop: Decimal | null;
  readonly netoCop: Decimal | null;
  readonly trmValor: Decimal | null;
  readonly trmDesde: Date | null;
  readonly provisional: boolean;
}

/** bruto → pesos (COP: a centavos; USD: con la TRM, o nulo sin ella) → retención → neto, con el redondeo del cálculo: centavos, mitad hacia arriba. */
export function montosDeReferencia(bruto: Decimal, moneda: "COP" | "USD", trm: TrmLeida | null, retencion: RetencionEstimada): MontosReferencia {
  const brutoCop = moneda === "COP" ? aCentavos(bruto) : trm === null ? null : aCentavos(multiplicar(bruto, trm.valor));
  const trmValor = moneda === "USD" && trm !== null ? trm.valor : null;
  const trmDesde = moneda === "USD" && trm !== null ? new Date(trm.desde.getTime()) : null;
  const provisional = moneda === "USD" && (trm === null || !trm.esDelDia);
  if (brutoCop === null) return { brutoCop, retencionCop: null, netoCop: null, trmValor, trmDesde, provisional };
  if (retencion.tasa === null) return { brutoCop, retencionCop: null, netoCop: brutoCop, trmValor, trmDesde, provisional };
  const retencionCop = aCentavos(multiplicar(brutoCop, retencion.tasa));
  return { brutoCop, retencionCop, netoCop: restar(brutoCop, retencionCop), trmValor, trmDesde, provisional };
}

/** Los montos que guarda un esperado, con la retención y la TRM dadas (por omisión, ninguna): lo que `esperadoDe` pone si nadie dice otra cosa. */
export function montosPorOmision(bruto: Decimal | null, moneda: "COP" | "USD"): MontosReferencia {
  if (bruto === null) return { brutoCop: null, retencionCop: null, netoCop: null, trmValor: null, trmDesde: null, provisional: moneda === "USD" };
  return montosDeReferencia(bruto, moneda, null, { origen: "SIN_DATO", tasa: null, base: null });
}

// ───────────── El modelo de las tres reglas nuevas ─────────────

export type MotivoDeMontos = "PESOS_INCOHERENTE" | "TRM_INCOHERENTE" | "RETENCION_INCOHERENTE";

/**
 * Las mutaciones finas del modelo (cada una debe MORIR con algún caso de la tabla; mutantes-union-montos.test.ts lo comprueba):
 * PESOS: no se cruza brutoCop · no se cruza netoCop · el neto ignora la retención · brutoCop se redondea hacia abajo · sin TRM no se exigen nulos.
 * TRM: la TRM no se cruza con la oficial · provisional=false sin cobertura · provisional=false exige el MISMO día (el texto literal del encargo) · provisional=true se rechaza ·
 *      sin TRM no se exige provisional=true ni trmDesde nulo · COP no se exige sin TRM.
 * RETENCION: SIN_DATO con tasa pasa · origen distinto de SIN_DATO con tasa nula pasa · retencionCop no se cruza con la tasa · retencionCop se redondea hacia abajo ·
 *      retencionCop nula si y solo si la tasa es nula (sobra: un USD sin TRM con tasa tiene retencionCop nula).
 */
export type MutacionDeMontos =
  | "BRUTO_COP_NO_SE_CRUZA" | "NETO_COP_NO_SE_CRUZA" | "NETO_IGNORA_RETENCION" | "BRUTO_COP_REDONDEA_ABAJO" | "SIN_TRM_NO_EXIGE_NULOS"
  | "TRM_NO_SE_CRUZA_CON_LA_OFICIAL" | "NO_PROVISIONAL_SIN_COBERTURA" | "NO_PROVISIONAL_EXIGE_MISMO_DIA" | "PROVISIONAL_SE_RECHAZA" | "SIN_TRM_NO_EXIGE_PROVISIONAL" | "COP_NO_EXIGE_SIN_TRM"
  | "SIN_DATO_CON_TASA_PASA" | "TASA_NULA_CON_ORIGEN_PASA" | "RETENCION_COP_NO_SE_CRUZA" | "RETENCION_COP_REDONDEA_ABAJO" | "RETENCION_NULA_SI_Y_SOLO_SI_TASA_NULA";

export const MUTACIONES_DE_MONTOS: readonly MutacionDeMontos[] = [
  "BRUTO_COP_NO_SE_CRUZA", "NETO_COP_NO_SE_CRUZA", "NETO_IGNORA_RETENCION", "BRUTO_COP_REDONDEA_ABAJO", "SIN_TRM_NO_EXIGE_NULOS",
  "TRM_NO_SE_CRUZA_CON_LA_OFICIAL", "NO_PROVISIONAL_SIN_COBERTURA", "NO_PROVISIONAL_EXIGE_MISMO_DIA", "PROVISIONAL_SE_RECHAZA", "SIN_TRM_NO_EXIGE_PROVISIONAL", "COP_NO_EXIGE_SIN_TRM",
  "SIN_DATO_CON_TASA_PASA", "TASA_NULA_CON_ORIGEN_PASA", "RETENCION_COP_NO_SE_CRUZA", "RETENCION_COP_REDONDEA_ABAJO", "RETENCION_NULA_SI_Y_SOLO_SI_TASA_NULA",
];

type Quitar = ReadonlySet<string>;

const nulosIguales = (a: Decimal | null, b: Decimal | null): boolean => (a === null || b === null ? a === b : a.eq(b));
const abajo = (d: Decimal): Decimal => d.toDecimalPlaces(2, Prisma.Decimal.ROUND_DOWN);

/** La TRM del esperado como la entiende el cálculo (provisional = no es del día). Sin trmValor no hay TRM. */
function trmGuardada(e: EsperadoGuardado): TrmLeida | null {
  return e.trmValor === null ? null : { valor: e.trmValor, desde: e.trmDesde ?? e.fechaPago, esDelDia: !e.provisional };
}

/** Los montos que el cálculo daría con lo que el esperado dice de su TRM y de su tasa (la tasa guardada NO se cruza: residuo aceptado). */
function recalculados(e: EsperadoGuardado, moneda: "COP" | "USD"): MontosReferencia {
  return montosDeReferencia(e.bruto ?? new Prisma.Decimal(0), moneda, trmGuardada(e), { origen: e.retencionOrigen, tasa: e.retencionTasa, base: null });
}

function pesosCoherentes(e: EsperadoGuardado, d: DecretoDeEsperado, quitar: Quitar): boolean {
  const ref = recalculados(e, d.moneda);
  if (quitar.has("SIN_TRM_NO_EXIGE_NULOS") && ref.brutoCop === null) return true;
  const bruto = quitar.has("BRUTO_COP_NO_SE_CRUZA")
    ? true
    : quitar.has("BRUTO_COP_REDONDEA_ABAJO") && e.brutoCop !== null && e.bruto !== null && d.moneda === "COP"
      ? e.brutoCop.eq(abajo(e.bruto))
      : nulosIguales(e.brutoCop, ref.brutoCop);
  if (!bruto) return false;
  if (quitar.has("NETO_COP_NO_SE_CRUZA")) return true;
  if (e.brutoCop === null) return e.netoCop === null;
  const descuento = quitar.has("NETO_IGNORA_RETENCION") ? new Prisma.Decimal(0) : (e.retencionCop ?? new Prisma.Decimal(0));
  return e.netoCop !== null && e.netoCop.eq(restar(e.brutoCop, descuento));
}

function trmCoherente(e: EsperadoGuardado, d: DecretoDeEsperado, oficial: TrmOficial, quitar: Quitar): boolean {
  if (d.moneda === "COP") return quitar.has("COP_NO_EXIGE_SIN_TRM") || (e.trmValor === null && e.trmDesde === null && e.provisional === false);
  if (e.trmValor === null) return quitar.has("SIN_TRM_NO_EXIGE_PROVISIONAL") || (e.trmDesde === null && e.provisional === true);
  if (e.trmDesde === null) return false;
  const vigencia = oficial.get(diaDe(e.trmDesde));
  if (vigencia === undefined) return false;
  if (!quitar.has("TRM_NO_SE_CRUZA_CON_LA_OFICIAL") && !vigencia.valor.eq(e.trmValor)) return false;
  if (e.provisional) return !quitar.has("PROVISIONAL_SE_RECHAZA");
  if (quitar.has("NO_PROVISIONAL_SIN_COBERTURA")) return true;
  const pago = diaDe(e.fechaPago);
  if (quitar.has("NO_PROVISIONAL_EXIGE_MISMO_DIA")) return diaDe(e.trmDesde) === pago;
  return diaDe(e.trmDesde) <= pago && pago <= diaDe(vigencia.hasta);
}

function retencionCoherente(e: EsperadoGuardado, d: DecretoDeEsperado, quitar: Quitar): boolean {
  const sinDato = e.retencionOrigen === "SIN_DATO";
  if (!quitar.has("SIN_DATO_CON_TASA_PASA") && sinDato && e.retencionTasa !== null) return false;
  if (!quitar.has("TASA_NULA_CON_ORIGEN_PASA") && !sinDato && e.retencionTasa === null) return false;
  if (quitar.has("RETENCION_COP_NO_SE_CRUZA")) return true;
  if (quitar.has("RETENCION_NULA_SI_Y_SOLO_SI_TASA_NULA") && (e.retencionTasa === null) !== (e.retencionCop === null)) return false;
  const esperada = e.brutoCop === null || e.retencionTasa === null
    ? null
    : quitar.has("RETENCION_COP_REDONDEA_ABAJO") ? abajo(multiplicar(e.brutoCop, e.retencionTasa)) : recalculados(e, d.moneda).retencionCop;
  return nulosIguales(e.retencionCop, esperada);
}

/**
 * El primer motivo de montos por el que `e` no corresponde a `d` (PESOS, luego TRM, luego RETENCION), o null. Se asume que el bruto ya se cruzó (MONTO_INCOHERENTE da antes).
 * `quitar` desactiva una familia entera (su motivo) o una mutación fina (MutacionDeMontos).
 */
export function fallaDeMontos(e: EsperadoGuardado, d: DecretoDeEsperado, oficial: TrmOficial, quitar: Quitar = new Set()): MotivoDeMontos | null {
  if (!quitar.has("PESOS_INCOHERENTE") && !pesosCoherentes(e, d, quitar)) return "PESOS_INCOHERENTE";
  if (!quitar.has("TRM_INCOHERENTE") && !trmCoherente(e, d, oficial, quitar)) return "TRM_INCOHERENTE";
  if (!quitar.has("RETENCION_INCOHERENTE") && !retencionCoherente(e, d, quitar)) return "RETENCION_INCOHERENTE";
  return null;
}

/** valor × cantidad del decreto, exacto (la misma cuenta del bruto). */
export const brutoDe = (d: DecretoDeEsperado, cantidad: bigint): Decimal => multiplicar(d.valorPorAccion, deCantidad(cantidad));
