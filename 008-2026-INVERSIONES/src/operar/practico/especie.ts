/**
 * Los datos de una especie en su historia para el resultado práctico de /operar: variaciones de precio a 1, 3 y 12
 * meses (las del análisis, no se recalculan), rango de 12 meses, volatilidad anual, costo promedio y ganancia o pérdida
 * sin vender. Hace falta historia de MINIMO_DIAS días de cierres y de 12 meses; con una escisión o un salto sin evento en
 * esos 12 meses los cierres crudos engañan: CON_EVENTO y sin rango. Puro: sin base, sin red y sin reloj.
 */
import { Prisma } from "@prisma/client";
import type { AnalisisEspecie, AvisoAnalisis } from "@/analisis/tipos";
import type { Cierre, Dia, EscisionLeida } from "@/proyecciones/tipos";
import { mayorHueco, rangoDeDoceMeses, type Hueco, type RangoAnual } from "./rango";

type Decimal = Prisma.Decimal;

/** Más de estos días calendario sin cierre se avisan como hueco. */
export const HUECO_MINIMO_DIAS = 10;
const CIEN = new Prisma.Decimal(100);
const MESES_MOSTRADOS = [1, 3, 12] as const;
const AVISOS_DE_EVENTO: ReadonlySet<string> = new Set(["ESCISION_SIN_RAZON", "ESCISION_SIN_CIERRE_DESTINO", "ESCISION_ENCADENADA", "SALTO_SIN_EVENTO"]);

export interface EntradaDatosEspecie {
  /** La especie en el análisis del antes; undefined si no está. */
  readonly analisis: AnalisisEspecie | undefined;
  /** Sus cierres guardados, ascendentes. */
  readonly cierres: readonly Cierre[];
  readonly avisos: readonly AvisoAnalisis[];
  readonly escisiones: readonly EscisionLeida[];
  readonly instrumentoId: string;
  /** El precio límite de la orden. */
  readonly limite: Decimal;
  /** Con el que se valora hoy la especie: el precio de trii Pro escrito o su último cierre. */
  readonly precioReferencia: Decimal | null;
  /** El costo de lo que tiene vivo CON la comisión de compra (src/lotes/costo.ts): el costo promedio y la ganancia sin vender del simulador cuadran con los lotes de la decisión. */
  readonly costoConComision: Decimal;
  readonly cantidad: bigint;
}

export interface VariacionVentana {
  readonly meses: (typeof MESES_MOSTRADOS)[number];
  /** Variación del precio (fracción: −0,04 es −4 %); null si la historia no alcanza. */
  readonly variacion: number | null;
  /** La rueda de donde se mide; null si la historia no alcanza. */
  readonly desde: Dia | null;
}

interface ConHistoria {
  /** El último cierre propio de la especie. */
  readonly hasta: Dia;
  readonly ventanas: readonly VariacionVentana[];
  /** null con un evento: el rango crudo engaña. */
  readonly rango: RangoAnual | null;
  /** null si el riesgo no cubre la especie. */
  readonly volatilidadAnual: number | null;
  readonly costoPromedio: Decimal | null;
  /** Ganancia o pérdida sin vender, en % sobre el costo promedio, con la referencia; null sin costo. */
  readonly sinVenderPct: Decimal | null;
  readonly hueco: Hueco | null;
}

export type DatosEspecie =
  | { readonly estado: "SIN_CIERRES" }
  | { readonly estado: "HISTORIA_CORTA"; readonly dias: number }
  | ({ readonly estado: "OK" } & ConHistoria)
  | ({ readonly estado: "CON_EVENTO" } & ConHistoria);

/** El costo (con comisión de compra) entre las acciones, exacto; null sin acciones o sin costo. */
export function costoPromedio(costo: Decimal, cantidad: bigint): Decimal | null {
  if (cantidad <= 0n || !costo.gt(0)) return null;
  return costo.div(cantidad.toString());
}

const diaDe = (d: Date): Dia => d.toISOString().slice(0, 10);

/** Si una escisión o un salto de la especie cae entre `desde` y `hasta` (inclusive). Exportada para la hoja de vida (rangos). */
export function hayEvento(e: Pick<EntradaDatosEspecie, "avisos" | "escisiones" | "instrumentoId">, desde: Dia, hasta: Dia): boolean {
  const enVentana = (dia: Dia | null): boolean => dia === null || (dia >= desde && dia <= hasta);
  const avisado = e.avisos.some((a) => a.instrumentoId === e.instrumentoId && AVISOS_DE_EVENTO.has(a.codigo) && enVentana(a.dia));
  const registrada = e.escisiones.some((x) => (x.origenId === e.instrumentoId || x.destinoId === e.instrumentoId) && enVentana(diaDe(x.fecha)));
  return avisado || registrada;
}

export function datosEspecie(e: EntradaDatosEspecie): DatosEspecie {
  const h = e.analisis?.historia;
  if (e.analisis === undefined || h === undefined || h.estado === "SIN_CIERRES" || e.cierres.length === 0) return { estado: "SIN_CIERRES" };
  if (h.estado === "HISTORIA_CORTA") return { estado: "HISTORIA_CORTA", dias: h.dias };
  const doce = h.ventanas[3];
  if (doce.estado !== "CALCULADA") return { estado: "HISTORIA_CORTA", dias: h.dias };
  const evento = hayEvento(e, doce.desde, h.hasta);
  const costo = costoPromedio(e.costoConComision, e.cantidad);
  const riesgo = e.analisis.riesgo;
  return {
    estado: evento ? "CON_EVENTO" : "OK",
    hasta: h.hasta,
    ventanas: MESES_MOSTRADOS.map((m) => {
      const v = h.ventanas.find((x) => x.meses === m)!;
      return v.estado === "CALCULADA" ? { meses: m, variacion: v.precio, desde: v.desde } : { meses: m, variacion: null, desde: null };
    }),
    rango: evento ? null : rangoDeDoceMeses(e.cierres, doce.desde, e.limite.toNumber()),
    volatilidadAnual: riesgo.estado === "CUBIERTA" ? riesgo.volatilidadAnual : null,
    costoPromedio: costo,
    sinVenderPct: costo === null || e.precioReferencia === null ? null : e.precioReferencia.sub(costo).div(costo).mul(CIEN),
    hueco: mayorHueco(e.cierres, doce.desde, HUECO_MINIMO_DIAS),
  };
}
