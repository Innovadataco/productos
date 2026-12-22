/**
 * INV-SPEC-18 · F4 · La unión de un movimiento esperado con SU decreto vigente. Puro: sin base, reloj ni red (la lectura es unidos.ts).
 * - Solo se evalúan las filas ESPERADO. REVISAR no se pinta ni se descarta: se cuenta en `porRevisar`. Los demás estados no cuentan.
 * - Cada ESPERADO se une al decreto vigente que dice su `decretoId` o se descarta con UN código, el primero que falla en el orden fijo de
 *   MOTIVOS_DESCARTE: decreto, clave, contenido (especie, tipo, cuota, anuncio, versión, moneda, valor), fechas, monto y, al final, lo que
 *   la pantalla pinta en pesos: PESOS, TRM y RETENCION (ALTO-1 de la revisión de seguridad: ninguna cifra llega a la vista sin cruzarse).
 * - La base no cruza especies ni montos (la defensa es esta unión): una fila coherente consigo misma pero con el decreto de otra no se une.
 * - El monto es EXACTO: el bruto guardado debe ser igual (`.eq`) a valor × cantidad del decreto, hasta el último decimal. Nunca a centavos.
 * - Los pesos se REHACEN con la misma cuenta del cálculo (`montosEsperadosDe`, sin redondeo propio) a partir del decreto, la cantidad, la TRM y la tasa
 *   que el esperado dice, y se comparan con lo guardado. La TRM guardada se cruza con la vigencia OFICIAL de su `desde` (cuarto parámetro; sin ella se
 *   cierra). Residuo aceptado: la tasa de retención guardada y la cantidad no se cruzan con nada externo.
 * - Los descartes salen solo como códigos: ni ids, ni claves, ni valores.
 */
import type { Prisma } from "@prisma/client";
import { montosEsperadosDe, type MontosDe } from "./calculo";
import type { DecretosParaEsperados } from "./leer";
import { deCantidad, multiplicar, restar } from "./montos";
import { claveDeEsperado, type EsperadoGuardado } from "./planificar";
import type { DecretoDeEsperado, TrmLeida } from "./tipos";
import { diaIso } from "./trm";

/** Los motivos por los que un esperado no se une, en el orden en que se evalúan. */
export const MOTIVOS_DESCARTE = [
  "DECRETO_NO_VIGENTE", "DECRETO_ANULADO", "CLAVE_DISTINTA", "ESPECIE_DISTINTA", "TIPO_DISTINTO", "CUOTA_DISTINTA", "ANUNCIO_DISTINTO",
  "VERSION_DISTINTA", "MONEDA_DISTINTA", "VALOR_DISTINTO", "FECHAS_DISTINTAS", "MONTO_INCOHERENTE", "PESOS_INCOHERENTE", "TRM_INCOHERENTE", "RETENCION_INCOHERENTE",
] as const;
export type MotivoDescarte = (typeof MOTIVOS_DESCARTE)[number];

export interface EsperadoUnido<E extends EsperadoGuardado = EsperadoGuardado> {
  readonly esperado: E;
  readonly decreto: DecretoDeEsperado;
  /** El pago ya pasó (fechaPago < hoy, día de negocio) y sigue sin confirmarse. Es una condición, no un descarte. */
  readonly vencido: boolean;
}

export interface ResultadoUnion<E extends EsperadoGuardado = EsperadoGuardado> {
  readonly unidos: readonly EsperadoUnido<E>[];
  /** Solo códigos: sin ids ni valores. */
  readonly descartados: readonly MotivoDescarte[];
  /** Cuántos esperados con estado REVISAR hay entre los evaluados (no se pintan como fila). */
  readonly porRevisar: number;
}

/** Una vigencia OFICIAL de la TRM: su valor y hasta cuándo rige (`null` = vigencia abierta: cubre todo día desde su `desde`). La llave del mapa es su `desde` como AAAA-MM-DD (diaIso). */
export interface VigenciaTrmOficial {
  readonly valor: Prisma.Decimal;
  readonly hasta: Date | null;
}
export type TrmOficial = ReadonlyMap<string, VigenciaTrmOficial>;

type Cumple = (e: EsperadoGuardado, d: DecretoDeEsperado, oficial: TrmOficial) => boolean;

/** El bruto guardado es valor × cantidad del decreto, exacto. Un bruto nulo en un ESPERADO es incoherente (no lanza). */
function montoCoherente(e: EsperadoGuardado, d: DecretoDeEsperado): boolean {
  if (e.bruto === null) return false;
  const exacto = multiplicar(d.valorPorAccion, deCantidad(e.cantidad));
  return e.bruto.eq(exacto);
}

const mismoDia = (a: Date, b: Date): boolean => diaIso(a) === diaIso(b);

/** Dos montos que pueden ser nulos son iguales por valor (no por escala); un NaN nunca iguala. */
const nulosIguales = (a: Prisma.Decimal | null, b: Prisma.Decimal | null): boolean => (a === null || b === null ? a === b : a.eq(b));

/** La TRM que el esperado dice haber usado, como la entiende el cálculo (provisional = no es la del día). Sin `trmValor` no hay TRM. */
const trmGuardada = (e: EsperadoGuardado): TrmLeida | null =>
  e.trmValor === null ? null : { valor: e.trmValor, desde: e.trmDesde ?? e.fechaPago, esDelDia: !e.provisional };

/** Los montos que el cálculo daría con el decreto, la cantidad, la TRM y la tasa que el esperado dice (la tasa guardada no se cruza: residuo aceptado). */
const rehacerMontos = (e: EsperadoGuardado, d: DecretoDeEsperado): MontosDe =>
  montosEsperadosDe(d, e.cantidad, trmGuardada(e), { origen: e.retencionOrigen, tasa: e.retencionTasa, base: null });

/** Los pesos son los del cálculo: brutoCop igual, y netoCop = brutoCop − retencionCop guardada (nulo si no hay brutoCop). La retención misma la cruza su regla. */
function pesosCoherentes(e: EsperadoGuardado, d: DecretoDeEsperado): boolean {
  if (!nulosIguales(e.brutoCop, rehacerMontos(e, d).brutoCop)) return false;
  if (e.brutoCop === null) return e.netoCop === null;
  return e.netoCop !== null && e.netoCop.eq(e.retencionCop === null ? e.brutoCop : restar(e.brutoCop, e.retencionCop));
}

/** Un provisional legítimo usa una TRM que ya empezó (desde ≤ pago) y que NO cubre el pago (hasta < pago; si lo cubriera sería la del día). Vigencia abierta (hasta nulo) cubre todo día desde su desde: nunca es provisional. No mira `hoy`. */
function provisionalAcotado(desde: Date, hasta: Date | null, pago: string): boolean {
  return diaIso(desde) <= pago && hasta !== null && diaIso(hasta) < pago;
}

/** ¿La TRM de un USD con `trmValor` es la oficial de su día? Con `provisional`, además acotada (provisionalAcotado); sin `provisional`, la vigencia debe cubrir el día de pago. */
function trmDeUsdCoherente(e: EsperadoGuardado, trmValor: Prisma.Decimal, oficial: TrmOficial): boolean {
  if (e.trmDesde === null) return false;
  const vigencia = oficial.get(diaIso(e.trmDesde));
  if (vigencia === undefined || !vigencia.valor.eq(trmValor)) return false;
  const pago = diaIso(e.fechaPago);
  if (e.provisional) return provisionalAcotado(e.trmDesde, vigencia.hasta, pago);
  // `hasta === null`: estado imposible: valor_serie_oficial.hasta es NOT NULL; se mantiene como defensa.
  return diaIso(e.trmDesde) <= pago && (vigencia.hasta === null || pago <= diaIso(vigencia.hasta));
}

/** COP: sin TRM y no provisional. USD sin TRM: provisional y sin fecha. USD con TRM: la oficial de su día (trmDeUsdCoherente). Sin la oficial se cierra. */
function trmCoherente(e: EsperadoGuardado, d: DecretoDeEsperado, oficial: TrmOficial): boolean {
  if (d.moneda === "COP") return e.trmValor === null && e.trmDesde === null && e.provisional === false;
  if (e.trmValor === null) return e.trmDesde === null && e.provisional === true;
  return trmDeUsdCoherente(e, e.trmValor, oficial);
}

/** SIN_DATO si y solo si no hay tasa, y la retención en pesos es la del cálculo con esa tasa (nula si no hay tasa ni brutoCop). */
function retencionCoherente(e: EsperadoGuardado, d: DecretoDeEsperado): boolean {
  if ((e.retencionOrigen === "SIN_DATO") !== (e.retencionTasa === null)) return false;
  const esperada = e.brutoCop === null || e.retencionTasa === null ? null : rehacerMontos(e, d).retencionCop;
  return nulosIguales(e.retencionCop, esperada);
}

/** Las reglas de contenido, en el orden fijo del contrato (la primera que falla da el código). */
const REGLAS: readonly (readonly [MotivoDescarte, Cumple])[] = [
  ["CLAVE_DISTINTA", (e) => e.clave === claveDeEsperado(e)],
  ["ESPECIE_DISTINTA", (e, d) => d.instrumentoId === e.instrumentoId],
  ["TIPO_DISTINTO", (e, d) => d.tipo === e.tipoDividendo],
  ["CUOTA_DISTINTA", (e, d) => d.cuota === e.cuota],
  ["ANUNCIO_DISTINTO", (e, d) => mismoDia(d.fechaAnuncio, e.fechaAnuncio)],
  ["VERSION_DISTINTA", (e, d) => d.version === e.decretoVersion],
  ["MONEDA_DISTINTA", (e, d) => d.moneda === e.monedaDecreto],
  ["VALOR_DISTINTO", (e, d) => d.valorPorAccion.eq(e.valorPorAccion)],
  ["FECHAS_DISTINTAS", (e, d) => mismoDia(d.fechaEx, e.fechaDerecho) && mismoDia(d.fechaPago, e.fechaPago)],
  ["MONTO_INCOHERENTE", montoCoherente],
  ["PESOS_INCOHERENTE", pesosCoherentes],
  ["TRM_INCOHERENTE", trmCoherente],
  ["RETENCION_INCOHERENTE", retencionCoherente],
];

/** El primer motivo por el que `e` no corresponde a `d`; null si corresponde. */
function primeraFalla(e: EsperadoGuardado, d: DecretoDeEsperado, oficial: TrmOficial): MotivoDescarte | null {
  return REGLAS.find(([, cumple]) => !cumple(e, d, oficial))?.[0] ?? null;
}

interface Decretos {
  readonly vigentes: ReadonlyMap<string, DecretoDeEsperado>;
  readonly anulados: ReadonlySet<string>;
}

/** Los decretos por id: vigentes (no reemplazados ni anulados) y los ids de los anulados vigentes. */
function indexarDecretos(decretos: DecretosParaEsperados): Decretos {
  const vigentes = new Map(decretos.vigentes.filter((d) => d.reemplazadoEn === null && !d.anulada).map((d) => [d.id, d] as const));
  const anulados = new Set(decretos.anulados.filter((d) => d.reemplazadoEn === null).map((d) => d.id));
  return { vigentes, anulados };
}

type Evaluacion = { readonly motivo: MotivoDescarte } | { readonly decreto: DecretoDeEsperado };

/** El decreto al que se une `e`, o el motivo por el que no se une. */
function evaluar(e: EsperadoGuardado, decretos: Decretos, oficial: TrmOficial): Evaluacion {
  const d = decretos.vigentes.get(e.decretoId);
  if (d === undefined) return { motivo: decretos.anulados.has(e.decretoId) ? "DECRETO_ANULADO" : "DECRETO_NO_VIGENTE" };
  const falla = primeraFalla(e, d, oficial);
  return falla === null ? { decreto: d } : { motivo: falla };
}

/**
 * Une cada esperado con su decreto vigente. El orden de la salida es el de la entrada. No muta nada. `hoy` es el día de negocio.
 * `trmOficial`: las vigencias oficiales de la TRM por su `desde`; sin ellas, o sin la del día que el esperado dice, su TRM no se puede cruzar y se descarta.
 * La firma pública conserva el tipo de lo que entra (p. ej. un esperado leído, con su `calculadoEn`): lo que sale es el mismo objeto.
 */
export function unirConDecreto<E extends EsperadoGuardado>(esperados: readonly E[], decretos: DecretosParaEsperados, hoy: Date, trmOficial?: TrmOficial): ResultadoUnion<E>;
export function unirConDecreto(esperados: readonly EsperadoGuardado[], decretos: DecretosParaEsperados, hoy: Date, trmOficial: TrmOficial = new Map()): ResultadoUnion {
  const indice = indexarDecretos(decretos);
  const unidos: EsperadoUnido[] = [];
  const descartados: MotivoDescarte[] = [];
  for (const e of esperados.filter((x) => x.estado === "ESPERADO")) {
    const r = evaluar(e, indice, trmOficial);
    if ("motivo" in r) descartados.push(r.motivo);
    else unidos.push({ esperado: e, decreto: r.decreto, vencido: diaIso(e.fechaPago) < diaIso(hoy) });
  }
  const porRevisar = esperados.filter((x) => x.estado === "REVISAR").length;
  return { unidos, descartados, porRevisar };
}
