/**
 * Señal 1 · dividendo vigente (D-039 §1, entrega E2'). Muestra la fecha ex, los días que faltan EN CALENDARIO (del 07-dic al 15-dic son 8),
 * el monto por acción en su moneda (USD sin convertir) y, en una venta, que vender antes de la ex deja sin el dividendo. No dice qué hacer.
 * Reutiliza `efectoDelDividendo` (decision/dividendo.ts) con la fecha de la orden = hoy; no repite su regla de la ex ni su cuenta de cobro.
 * Puro: recibe los decretos YA leídos (`proximos` y `proximosUsd`, la forma de `datos-oficiales/decretos/leer.ts`); el servidor los lee y los pasa.
 *
 * Con fila de umbrales: AVISO (rojo) si los días ≤ `dividendoDiasAviso`, SIN_AVISO si no, con su umbral en días. Sin fila: SIN_DATO «SIN_UMBRALES»
 * (GATE #3), sin umbral, y gana sobre los demás motivos. Todos los resultados de `efectoDelDividendo` están mapeados:
 * - CON_DECRETO: el valor en pesos, con la cuenta de cobro de la orden (`cobra`), la fecha de pago y el total (`bruto`). Si la próxima ex no
 *   trae decretos en efectivo: SIN_DATO «PROXIMA_EX_SIN_EFECTIVO», nunca «0 por acción». Solo mira la próxima ex;
 *   no busca una siguiente con efectivo (eso es decisión de producto);
 * - SOLO_USD: el monto en USD (la suma de los decretos de la primera ex), sin campo `cobra` porque esa cuenta es solo en pesos, con la fecha
 *   de pago (la más tardía) y el total = valor × las mismas acciones que usa `bruto`; no es un SIN_DATO;
 * - SIN_DECRETO: SIN_DATO «SIN_DECRETO» (con el umbral a la vista; sin fila, «SIN_UMBRALES»);
 * - RECHAZADA: RangeError. La cantidad y la fecha son un defecto de quien llama, como en `exigirOrden`; un motivo de SIN_DATO diría «no hay
 *   dividendo» cuando lo que pasó es una orden mal armada. El mensaje lleva solo el código fijo.
 */
import { Prisma } from "@prisma/client";
import type { Proximo, ProximoEnUsd } from "@/datos-oficiales/decretos/proximos";
import { efectoDelDividendo, type EfectoDelDividendo } from "@/operar/decision/dividendo";
import { MS_POR_DIA } from "@/plan/fechas";
import type { CalendarioBvc } from "@/precios/negociacion";
import { aDecimal, exigirMagnitudDeCantidad, senalConUmbral, senalSinDato, texto, umbralDeFila } from "./construir";
import type { AntesDeLaEx, SenalConUmbralDe, SenalDividendo, SenalSinFilaDe, UmbralesSenales, ValorDividendo } from "./tipos";

export interface EntradaDividendoSenal {
  /** Los próximos en pesos (`proximosPorMonedaDeEspecieEnFoto().pesos`). */
  readonly proximos: readonly Proximo[];
  /** Los próximos en USD, sin convertir (`.usd`); sin ellos, no hay nada en dólares. */
  readonly proximosUsd?: readonly ProximoEnUsd[];
  /** Nemotécnico de la especie de la orden. */
  readonly especie: string;
  readonly lado: "COMPRA" | "VENTA";
  readonly cantidad: bigint;
  /** Fecha de negocio inyectada (día de Bogotá a medianoche UTC): es la fecha de la orden y el origen de los días. Nunca el reloj. */
  readonly hoy: Date;
  readonly tenenciaActual: bigint;
  readonly calendario: CalendarioBvc;
  /** La fila de umbrales (la que sale de `leerUmbralesSenales`); null si no hay fila: SIN_DATO «SIN_UMBRALES». */
  readonly umbrales: UmbralesSenales | null;
}

/** N-2 · el total en USD (valor × acciones) se calcula con 40 cifras significativas, no con las 20 del Decimal de Prisma: la cantidad trae hasta 20 cifras y el valor por acción hasta 13. */
const Decimal40 = Prisma.Decimal.clone({ precision: 40 });

const diaIso = (d: Date): string => d.toISOString().slice(0, 10);
const diasEntre = (desde: Date, hasta: Date): number => Math.round((hasta.getTime() - desde.getTime()) / MS_POR_DIA);

type Efecto = Exclude<EfectoDelDividendo, { tipo: "SIN_DECRETO" | "RECHAZADA" }>;

const maxFecha = (fechas: readonly Date[]): Date => new Date(Math.max(...fechas.map((f) => f.getTime())));

/** Las acciones sobre las que se cuenta el total: en venta, solo las que se tienen (el mismo criterio de `bruto` de `efectoDelDividendo`). */
const efectivas = (e: EntradaDividendoSenal): bigint => {
  if (e.lado !== "VENTA") return e.cantidad;
  const hasta = e.cantidad < e.tenenciaActual ? e.cantidad : e.tenenciaActual;
  return hasta > 0n ? hasta : 0n; // una tenencia negativa se recorta a 0, como `maximo(0n, …)` de efectoDelDividendo
};

/** El valor por acción de un decreto que se va a mostrar: finito y mayor que cero (la base lo exige, pero la señal es pura y no confía). */
function exigirValorPorAccion(valor: Prisma.Decimal): void {
  if (!valor.isFinite() || !valor.gt(0)) throw new RangeError("Dividendo: el valor por acción debe ser un número finito mayor que cero.");
}

/** null si el efecto no trae nada que mostrar: la próxima ex sin decretos en efectivo, o sin decretos en USD. */
function valorDe(efecto: Efecto, e: EntradaDividendoSenal): ValorDividendo | null {
  const antesDeLaEx: AntesDeLaEx = e.lado === "VENTA" ? "LO_PIERDE_SI_VENDE_ANTES" : "LO_RECIBE_SI_COMPRA_ANTES";
  if (efecto.tipo === "CON_DECRETO") {
    if (!efecto.decretos.some((d) => d.enEfectivo)) return null;
    return {
      moneda: "COP", fechaEx: diaIso(efecto.fechaEx), dias: diasEntre(e.hoy, efecto.fechaEx), fechaPago: diaIso(efecto.fechaPago),
      valorPorAccion: texto(efecto.valorPorAccion), total: texto(efecto.bruto), acciones: String(efectivas(e)), cobra: efecto.cobra, antesDeLaEx,
    };
  }
  const [primero] = efecto.decretos;
  if (primero === undefined) return null;
  // Todo decreto en USD es dinero: la base prohíbe FRACCION_ESCISION en un decreto (CHECK tipo <> 'FRACCION_ESCISION',
  // migración 20261122030100_datos_oficiales:122) y el importador solo admite ORDINARIO y EXTRAORDINARIO (decretos/filas.ts:25).
  // Por eso se suman todos los de la primera ex, sin filtrar por tipo.
  const mismaEx = efecto.decretos.filter((d) => d.fechaEx.getTime() === primero.fechaEx.getTime());
  const valor = mismaEx.reduce((suma, d) => suma.plus(d.valorPorAccionUsd), primero.valorPorAccionUsd.mul(0));
  return {
    moneda: "USD", fechaEx: diaIso(primero.fechaEx), dias: diasEntre(e.hoy, primero.fechaEx), fechaPago: diaIso(maxFecha(mismaEx.map((d) => d.fechaPago))),
    valorPorAccion: texto(valor), total: texto(new Decimal40(valor).mul(aDecimal(efectivas(e)))), acciones: String(efectivas(e)), antesDeLaEx,
  };
}

export function senalDividendo(entrada: EntradaDividendoSenal & { readonly umbrales: UmbralesSenales }): SenalConUmbralDe<"dividendo">;
export function senalDividendo(entrada: EntradaDividendoSenal & { readonly umbrales: null }): SenalSinFilaDe<"dividendo">;
export function senalDividendo(entrada: EntradaDividendoSenal): SenalDividendo;
export function senalDividendo(entrada: EntradaDividendoSenal): SenalDividendo {
  const deFila = entrada.umbrales === null ? null : umbralDeFila(entrada.umbrales, "dividendo");
  if (typeof entrada.cantidad === "bigint") exigirMagnitudDeCantidad(entrada.cantidad);
  // La frontera: los valores de la especie se validan ANTES de calcular, para que el mensaje sea uno solo (el cálculo de abajo también rechaza NaN, con otro texto).
  entrada.proximos.filter((p) => p.nemotecnico === entrada.especie).forEach((p) => exigirValorPorAccion(p.valorPorAccion));
  (entrada.proximosUsd ?? []).filter((p) => p.nemotecnico === entrada.especie).forEach((p) => exigirValorPorAccion(p.valorPorAccionUsd));
  const efecto = efectoDelDividendo({
    proximos: entrada.proximos, proximosUsd: entrada.proximosUsd, especie: entrada.especie, lado: entrada.lado, cantidad: entrada.cantidad,
    fechaOrden: entrada.hoy, hoy: entrada.hoy, tenenciaActual: entrada.tenenciaActual, equilibrio: null, calendario: entrada.calendario,
  });
  if (efecto.tipo === "RECHAZADA") throw new RangeError(`Dividendo: la orden se rechazó (${efecto.motivo}).`);
  // GATE #3: sin fila, SIN_UMBRALES gana sobre «SIN_DECRETO» y «PROXIMA_EX_SIN_EFECTIVO»; la orden rechazada (defecto de quien llama) sigue lanzando.
  if (deFila === null) return senalSinDato("dividendo", "SIN_UMBRALES", null);
  if (efecto.tipo === "SIN_DECRETO") return senalSinDato("dividendo", "SIN_DECRETO", deFila.marca);
  const valor = valorDe(efecto, entrada);
  if (valor === null) return senalSinDato("dividendo", "PROXIMA_EX_SIN_EFECTIVO", deFila.marca);
  return senalConUmbral("dividendo", valor, deFila, { numerador: new Prisma.Decimal(valor.dias), denominador: new Prisma.Decimal(1) });
}
