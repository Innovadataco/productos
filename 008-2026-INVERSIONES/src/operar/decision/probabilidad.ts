/**
 * Probabilidad de superar el equilibrio S* y ganancia neta de una compra, a 1, 3, 6 y 12 meses (frente R, S2: «el sistema
 * calcula, la IA opina»). Sobre las trayectorias de precio de `escenariosEspecie`:
 *   probabilidad = P(precio a m meses ≥ S*), la fracción de trayectorias con ese precio o más;
 *   ganancia de una trayectoria = Q·Sₘ − comisión de venta(Q·Sₘ) − costo de entrada.
 * La mediana de la ganancia y su rango (p5 y p95, percentil tipo 7 como el del motor) salen de ahí. Sin dividendos (los suma
 * S3). S* y la comisión de venta llegan de afuera: aquí no se calculan. Sin historia suficiente no hay cifras. Puro; no cambia
 * lo que recibe.
 */
import { Prisma } from "@prisma/client";
import { HORIZONTES_DECISION, type AbanicoPrecio, type EscenariosEspecie } from "./escenarios-especie";

export { HORIZONTES_DECISION };
type Decimal = Prisma.Decimal;

export interface EntradaGanancia {
  /** Acciones compradas (Q): no negativa. */
  readonly cantidad: Decimal;
  /** Lo que cuesta entrar: el valor de la compra más su comisión. */
  readonly costoEntrada: Decimal;
  /** La comisión de venta de un valor de venta dado (con la tarifa vigente). */
  readonly comisionVenta: (valorVenta: Decimal) => Decimal;
}

export interface RangoGanancia {
  readonly mediana: Decimal;
  readonly p5: Decimal;
  readonly p95: Decimal;
}

export interface HorizonteDecision {
  readonly mes: number;
  readonly probabilidad: number;
  readonly ganancia: RangoGanancia;
  readonly abanico: AbanicoPrecio;
}

export interface EntradaDecision extends EntradaGanancia {
  /** El precio de equilibrio S*. */
  readonly sEstrella: Decimal;
}

export type DecisionProbabilidad =
  | { readonly estado: "OK"; readonly referencia: number; readonly horizontes: readonly HorizonteDecision[] }
  | { readonly estado: "HISTORIA_CORTA"; readonly dias: number }
  | { readonly estado: "SIN_CIERRES" };

function exigirTrayectorias(precios: ArrayLike<number>): void {
  if (precios.length === 0) throw new RangeError("Sin trayectorias.");
}

export function probabilidadAlcanzar(precios: ArrayLike<number>, sEstrella: Decimal): number {
  exigirTrayectorias(precios);
  let arriba = 0;
  for (let i = 0; i < precios.length; i += 1) if (new Prisma.Decimal(precios[i]!).gte(sEstrella)) arriba += 1;
  return arriba / precios.length;
}

/** Percentil tipo 7 (el del motor) sobre Decimal ya ordenados, con el porcentaje entero para que la posición sea exacta. */
function percentilDecimal(ordenados: readonly Decimal[], porcentaje: number): Decimal {
  const h = new Prisma.Decimal(ordenados.length - 1).mul(porcentaje).div(100);
  const abajo = h.floor();
  const a = ordenados[abajo.toNumber()]!;
  const b = ordenados[Math.min(abajo.toNumber() + 1, ordenados.length - 1)]!;
  return a.add(b.sub(a).mul(h.sub(abajo)));
}

export function gananciaNeta(precios: ArrayLike<number>, e: EntradaGanancia): RangoGanancia {
  exigirTrayectorias(precios);
  if (e.cantidad.isNegative()) throw new RangeError("La cantidad no puede ser negativa.");
  const ganancias = Array.from(precios, (precio) => {
    const venta = e.cantidad.mul(new Prisma.Decimal(precio));
    return venta.sub(e.comisionVenta(venta)).sub(e.costoEntrada);
  }).sort((a, b) => a.cmp(b));
  return { mediana: percentilDecimal(ganancias, 50), p5: percentilDecimal(ganancias, 5), p95: percentilDecimal(ganancias, 95) };
}

/**
 * La decisión de una COMPRA sobre los escenarios YA calculados (B3: un solo motor por simulación; aquí no se corre ninguna simulación: la corrida es la misma que la de la señal 8).
 * Sin historia suficiente o sin cierres, el estado del motor pasa tal cual.
 */
export function decisionDesdeEscenarios(esc: EscenariosEspecie, e: EntradaDecision): DecisionProbabilidad {
  if (esc.estado !== "OK") return esc;
  const horizontes = HORIZONTES_DECISION.map((mes): HorizonteDecision => {
    const precios = esc.precios.get(mes)!;
    return { mes, probabilidad: probabilidadAlcanzar(precios, e.sEstrella), ganancia: gananciaNeta(precios, e), abanico: esc.abanicos.get(mes)! };
  });
  return { estado: "OK", referencia: esc.referencia, horizontes };
}
