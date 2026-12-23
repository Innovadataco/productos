/**
 * INV-SPEC-18 · movimientos esperados: los tipos del módulo. Puro: sin base ni servidor. Un esperado es una ESTIMACIÓN: no es caja y no
 * entra a ningún total ni a la conciliación (la SPEC 20 lo confirma). Se calcula desde el decreto VIGENTE, nunca desde Yahoo.
 * Estos tipos son el contrato que fijan las pruebas de tests/unit/esperados/. Un esperado se recalcula al guardar un decreto y con el CLI
 * (scripts/recalcular-esperados.ts); no hay ciclo diario, así que puede quedar viejo (p. ej. una TRM nueva) hasta el siguiente recálculo.
 */
import type { Prisma, TipoDividendo } from "@prisma/client";
import type { MonedaDecreto } from "../datos-oficiales/decretos/moneda";
import type { MovimientoTenencia } from "../plan/tenencia";

type Decimal = Prisma.Decimal;

/** El tipo del movimiento esperado (CHECK de la tabla): hoy solo dividendos. */
export const TIPO_ESPERADO = "DIVIDENDO" as const;

/** Los estados que se GUARDAN. «Vencido» no se guarda: es una condición de lectura (fechaPago < hoy y ESPERADO). */
export const ESTADOS_ESPERADO = ["ESPERADO", "SIN_DERECHO", "ANULADO", "REVISAR"] as const;
export type EstadoEsperado = (typeof ESTADOS_ESPERADO)[number];

export const MOTIVOS_REVISAR_ESPERADO = ["TENENCIA_NEGATIVA", "DECRETO_REPETIDO"] as const;
export type MotivoRevisarEsperado = (typeof MOTIVOS_REVISAR_ESPERADO)[number];

/** De dónde sale la retención: del último pago real (APRENDIDA), del parámetro de la versión vigente (POR_DEFECTO) o de ninguna parte (SIN_DATO). */
export const ORIGENES_RETENCION = ["APRENDIDA", "POR_DEFECTO", "SIN_DATO"] as const;
export type OrigenRetencion = (typeof ORIGENES_RETENCION)[number];

/** Una versión de un decreto de dividendo, tal como la lee el recálculo. `reemplazadoEn` nulo = vigente. */
export interface DecretoDeEsperado {
  readonly id: string;
  readonly instrumentoId: string;
  readonly tipo: TipoDividendo;
  readonly cuota: number;
  readonly fechaAnuncio: Date;
  /** En la moneda del decreto (COP o USD), hasta 6 decimales. */
  readonly valorPorAccion: Decimal;
  readonly moneda: MonedaDecreto;
  readonly fechaEx: Date;
  readonly fechaPago: Date;
  readonly version: number;
  readonly anulada: boolean;
  readonly reemplazadoEn: Date | null;
}

/** La TRM ya leída por quien llama (valorVigenteEn de la fecha de pago, o ultimoValor a min(fechaPago, hoy)). */
export interface TrmLeida {
  /** COP por USD. */
  readonly valor: Decimal;
  /** El desde de la vigencia leída. */
  readonly desde: Date;
  /** true si es la TRM vigente en la fecha de pago misma; false si es la última anterior (provisional). */
  readonly esDelDia: boolean;
}

/** La retención estimada que se aplica al bruto: una tasa (fracción, 0,08 = 8 %) y de dónde sale. */
export interface RetencionEstimada {
  readonly origen: OrigenRetencion;
  /** (bruto − neto) / bruto del último pago; null si SIN_DATO. */
  readonly tasa: Decimal | null;
  /** Cómo se midió la tasa del último pago: en pesos, o en dólares × la TRM del pago de ese pago. null si no es APRENDIDA. */
  readonly base: "BRUTO_MENOS_NETO" | "BRUTO_X_TRM_MENOS_NETO" | null;
}

export interface EntradaCalculo {
  /** Las versiones de UNA clave de decreto (especie, tipo, anuncio, cuota): cuentan las vigentes (`reemplazadoEn` nulo). */
  readonly decretos: readonly DecretoDeEsperado[];
  /** Movimientos de la tenencia de la especie (órdenes aprobadas y lotes de escisión: movimientosDeEspecies). */
  readonly movimientos: readonly MovimientoTenencia[];
  /** Fecha de negocio en Colombia. */
  readonly hoy: Date;
  readonly retencionEstimada: RetencionEstimada;
  /** null si no hay ninguna TRM. Se ignora si el decreto es en COP. */
  readonly trm: TrmLeida | null;
}

/** Un movimiento esperado calculado (lo que se guardaría como una versión). Sin montos reales en ningún fixture: solo datos ficticios. */
export interface Esperado {
  readonly estado: EstadoEsperado;
  readonly motivo: MotivoRevisarEsperado | null;
  // La clave natural (sin versión): su sha256 es `clave` en la tabla.
  readonly instrumentoId: string;
  readonly tipoDividendo: TipoDividendo;
  readonly fechaAnuncio: Date;
  readonly cuota: number;
  // El decreto vigente que se usó.
  readonly decretoId: string;
  readonly decretoVersion: number;
  readonly monedaDecreto: MonedaDecreto;
  readonly valorPorAccion: Decimal;
  /** La fecha que da derecho: la ex que publicó la fuente (no se calcula). */
  readonly fechaDerecho: Date;
  /** La fecha del movimiento esperado: la de pago del decreto. */
  readonly fechaPago: Date;
  /** Acciones que cobran: la tenencia al cierre del día anterior a la ex (con ex futura, a min(ex − 1, hoy)). */
  readonly cantidad: bigint;
  /** false mientras la cantidad todavía puede cambiar (la ex no ha llegado). */
  readonly cantidadFija: boolean;
  /** valor × cantidad en la moneda del decreto, exacto. null en SIN_DERECHO y ANULADO. */
  readonly bruto: Decimal | null;
  /** En pesos, a centavos (mitad hacia arriba). null en SIN_DERECHO, ANULADO y un USD sin ninguna TRM. */
  readonly brutoCop: Decimal | null;
  /** null si la retención es SIN_DATO (o si no hay monto). */
  readonly retencionCop: Decimal | null;
  readonly netoCop: Decimal | null;
  readonly retencionOrigen: OrigenRetencion;
  readonly retencionTasa: Decimal | null;
  /** Solo en USD. */
  readonly trmValor: Decimal | null;
  readonly trmDesde: Date | null;
  /** USD sin la TRM del día de pago (o sin ninguna). Siempre false en COP. */
  readonly provisional: boolean;
  /** Las etiquetas de pantalla que aplican («provisional: TRM del …», «retención por confirmar»). */
  readonly etiquetas: readonly string[];
}

export type { MovimientoTenencia, MonedaDecreto };
