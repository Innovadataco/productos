/**
 * INV-SPEC-18 · F3b · Del contexto leído a los esperados que corresponden: uno por cada clave de decreto (especie, tipo, anuncio, cuota) con una
 * versión vigente, anulada o no. Puro: sin base ni reloj (`hoy` entra por parámetro). Por cada clave estima la retención (último pago real de la
 * especie, o el parámetro vigente) y toma la TRM que se leyó para su fecha de pago, y deja el cálculo a `calcularEsperado`.
 * Una especie SIN tenencia (cantidad 0) y sin un esperado vigente no tiene nada que mostrar: un SIN_DERECHO o un ANULADO nuevo sería una fila sin
 * información, una por cada decreto de una especie que el dueño no tiene. Ese caso no se crea; si ya hay un esperado, sí se actualiza (quedarse sin
 * acciones antes de la ex vuelve SIN_DERECHO al que era ESPERADO).
 */
import { calcularEsperado, estimarRetencion } from "./calculo";
import type { ContextoRecalculo } from "./contexto";
import { claveDeEsperado, type EsperadoGuardado } from "./planificar";
import { diaIso } from "./trm";
import type { DecretoDeEsperado, Esperado, TrmLeida } from "./tipos";

/** La clave natural de un decreto, sin versión ni moneda: el JSON evita que dos campos distintos den el mismo texto. */
const claveDeDecreto = (d: DecretoDeEsperado): string => JSON.stringify([d.instrumentoId, d.tipo, diaIso(d.fechaAnuncio), d.cuota]);

function porClave(decretos: readonly DecretoDeEsperado[]): ReadonlyMap<string, readonly DecretoDeEsperado[]> {
  const mapa = new Map<string, DecretoDeEsperado[]>();
  for (const d of decretos) mapa.set(claveDeDecreto(d), [...(mapa.get(claveDeDecreto(d)) ?? []), d]);
  return mapa;
}

/** La TRM de un decreto en USD (null si no hay ninguna o si es en pesos: se ignora). */
const trmDe = (c: ContextoRecalculo, d: DecretoDeEsperado): TrmLeida | null => (d.moneda === "USD" ? (c.trmPorFechaDePago.get(diaIso(d.fechaPago)) ?? null) : null);

function esperadoDeLaClave(c: ContextoRecalculo, versiones: readonly DecretoDeEsperado[], hoy: Date): Esperado {
  const decreto = versiones[0]!;
  const retencionEstimada = estimarRetencion({
    instrumentoId: decreto.instrumentoId, monedaDecreto: decreto.moneda, fechaPago: decreto.fechaPago, grupos: c.grupos,
    trmPorFechaDePago: c.trmDePagosReales, retencionPorDefectoPct: c.parametro?.retencionPorDefectoPct ?? null,
  });
  return calcularEsperado({ decretos: versiones, movimientos: c.movimientos.get(decreto.instrumentoId) ?? [], hoy, retencionEstimada, trm: trmDe(c, decreto) });
}

/** ¿Es un SIN_DERECHO o un ANULADO sin tenencia y sin esperado vigente previo? Es el que no se crea. */
const esFilaVacia = (e: Esperado, existentes: ReadonlySet<string>): boolean =>
  e.cantidad === 0n && (e.estado === "SIN_DERECHO" || e.estado === "ANULADO") && !existentes.has(claveDeEsperado(e));

/** Los esperados que corresponden a lo leído, en un orden estable (especie, anuncio, cuota). */
export function calcularObjetivos(c: ContextoRecalculo, hoy: Date): readonly Esperado[] {
  const existentes = new Set(c.guardados.map((g: EsperadoGuardado) => g.clave));
  return [...porClave([...c.decretos.vigentes, ...c.decretos.anulados]).values()]
    .map((versiones) => esperadoDeLaClave(c, versiones, hoy))
    .filter((e) => !esFilaVacia(e, existentes));
}
