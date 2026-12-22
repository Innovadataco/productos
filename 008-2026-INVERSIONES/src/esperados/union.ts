/**
 * INV-SPEC-18 · F4 · La unión de un movimiento esperado con SU decreto vigente. Puro: sin base, reloj ni red (la lectura es unidos.ts).
 * - Solo se evalúan las filas ESPERADO. REVISAR no se pinta ni se descarta: se cuenta en `porRevisar`. Los demás estados no cuentan.
 * - Cada ESPERADO se une al decreto vigente que dice su `decretoId` o se descarta con UN código, el primero que falla en el orden fijo de
 *   MOTIVOS_DESCARTE: decreto, clave, contenido (especie, tipo, cuota, anuncio, versión, moneda, valor), fechas y monto.
 * - La base no cruza especies ni montos (la defensa es esta unión): una fila coherente consigo misma pero con el decreto de otra no se une.
 * - El monto es EXACTO: el bruto guardado debe ser igual (`.eq`) a valor × cantidad del decreto, hasta el último decimal. Nunca a centavos.
 * - Los descartes salen solo como códigos: ni ids, ni claves, ni valores.
 */
import type { DecretosParaEsperados } from "./leer";
import { deCantidad, multiplicar } from "./montos";
import { claveDeEsperado, type EsperadoGuardado } from "./planificar";
import type { DecretoDeEsperado } from "./tipos";
import { diaIso } from "./trm";

/** Los motivos por los que un esperado no se une, en el orden en que se evalúan. */
export const MOTIVOS_DESCARTE = [
  "DECRETO_NO_VIGENTE", "DECRETO_ANULADO", "CLAVE_DISTINTA", "ESPECIE_DISTINTA", "TIPO_DISTINTO", "CUOTA_DISTINTA", "ANUNCIO_DISTINTO",
  "VERSION_DISTINTA", "MONEDA_DISTINTA", "VALOR_DISTINTO", "FECHAS_DISTINTAS", "MONTO_INCOHERENTE",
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

type Cumple = (e: EsperadoGuardado, d: DecretoDeEsperado) => boolean;

/** El bruto guardado es valor × cantidad del decreto, exacto. Un bruto nulo en un ESPERADO es incoherente (no lanza). */
function montoCoherente(e: EsperadoGuardado, d: DecretoDeEsperado): boolean {
  if (e.bruto === null) return false;
  const exacto = multiplicar(d.valorPorAccion, deCantidad(e.cantidad));
  return e.bruto.eq(exacto);
}

const mismoDia = (a: Date, b: Date): boolean => diaIso(a) === diaIso(b);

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
];

/** El primer motivo por el que `e` no corresponde a `d`; null si corresponde. */
function primeraFalla(e: EsperadoGuardado, d: DecretoDeEsperado): MotivoDescarte | null {
  return REGLAS.find(([, cumple]) => !cumple(e, d))?.[0] ?? null;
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
function evaluar(e: EsperadoGuardado, decretos: Decretos): Evaluacion {
  const d = decretos.vigentes.get(e.decretoId);
  if (d === undefined) return { motivo: decretos.anulados.has(e.decretoId) ? "DECRETO_ANULADO" : "DECRETO_NO_VIGENTE" };
  const falla = primeraFalla(e, d);
  return falla === null ? { decreto: d } : { motivo: falla };
}

/**
 * Une cada esperado con su decreto vigente. El orden de la salida es el de la entrada. No muta nada. `hoy` es el día de negocio.
 * La firma pública conserva el tipo de lo que entra (p. ej. un esperado leído, con su `calculadoEn`): lo que sale es el mismo objeto.
 */
export function unirConDecreto<E extends EsperadoGuardado>(esperados: readonly E[], decretos: DecretosParaEsperados, hoy: Date): ResultadoUnion<E>;
export function unirConDecreto(esperados: readonly EsperadoGuardado[], decretos: DecretosParaEsperados, hoy: Date): ResultadoUnion {
  const indice = indexarDecretos(decretos);
  const unidos: EsperadoUnido[] = [];
  const descartados: MotivoDescarte[] = [];
  for (const e of esperados.filter((x) => x.estado === "ESPERADO")) {
    const r = evaluar(e, indice);
    if ("motivo" in r) descartados.push(r.motivo);
    else unidos.push({ esperado: e, decreto: r.decreto, vencido: diaIso(e.fechaPago) < diaIso(hoy) });
  }
  const porRevisar = esperados.filter((x) => x.estado === "REVISAR").length;
  return { unidos, descartados, porRevisar };
}
