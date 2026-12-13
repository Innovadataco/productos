/**
 * Hallazgo 16 · una VENTA se compara contra lo que se recibe HOY, no contra el costo de los lotes. Puro y exacto (Decimal).
 *   N_hoy = Q·P_lím − comisión(Q·P_lím)      (el precio de hoy es el precio límite)
 *   N_i,m = Q·S_i,m − comisión(Q·S_i,m)      (con la tarifa de venta de HOY)
 *   Δ     = N_i,m − N_hoy
 *   p_m   = #{Δ > 0} / n                     (mayor estricto: Δ = 0 no cuenta)
 * y la mediana, el p5 y el p95 de Δ (`gananciaNeta` con el costo de entrada = N_hoy, percentil tipo 7). La comisión es la de
 * `desgloseConTarifa` (con su mínimo, fijo, IVA y otros cargos): aquí no se repite su fórmula. Sin dividendos. Muestra números;
 * no recomienda vender ni mantener.
 */
import { Prisma } from "@prisma/client";
import { desgloseConTarifa } from "../simulador/tarifa";
import type { TarifaSimulada } from "../simulador/tipos";
import { gananciaNeta, type RangoGanancia } from "./probabilidad";

type Decimal = Prisma.Decimal;

export interface EntradaMantener {
  /** Acciones que se venden (Q): positiva. */
  readonly cantidad: bigint;
  /** El precio límite de la orden (el precio de hoy): positivo. */
  readonly precioLimite: Decimal;
  /** La tarifa de VENTA de hoy; la comisión futura se calcula con ella. */
  readonly tarifaVenta: TarifaSimulada;
  /** Mes → el precio de cada trayectoria a ese mes. */
  readonly trayectorias: ReadonlyMap<number, ArrayLike<number>>;
}

export interface HorizonteMantener {
  readonly mes: number;
  /** P(mantener da más neto que vender hoy): fracción de trayectorias con Δ > 0. */
  readonly probabilidad: number;
  /** Mediana, p5 y p95 de Δ = N_i,m − N_hoy. */
  readonly ganancia: RangoGanancia;
}

export interface ResultadoMantener {
  readonly netoHoy: Decimal;
  readonly horizontes: readonly HorizonteMantener[];
}

export function mantenerContraNetoDeHoy(e: EntradaMantener): ResultadoMantener {
  if (e.cantidad <= 0n) throw new RangeError("La cantidad debe ser positiva.");
  if (!e.precioLimite.gt(0)) throw new RangeError("El precio límite debe ser positivo.");
  const cantidad = new Prisma.Decimal(e.cantidad.toString());
  const comisionVenta = (valor: Decimal): Decimal => desgloseConTarifa(valor, e.tarifaVenta).total;
  const netoDe = (precio: Decimal): Decimal => {
    const valor = cantidad.mul(precio);
    return valor.sub(comisionVenta(valor));
  };
  const netoHoy = netoDe(e.precioLimite);
  const horizontes = [...e.trayectorias.keys()].sort((a, b) => a - b).map((mes): HorizonteMantener => {
    const precios = e.trayectorias.get(mes)!;
    const ganancia = gananciaNeta(precios, { cantidad, costoEntrada: netoHoy, comisionVenta });
    let mas = 0;
    for (let i = 0; i < precios.length; i += 1) if (netoDe(new Prisma.Decimal(precios[i]!)).gt(netoHoy)) mas += 1;
    return { mes, probabilidad: mas / precios.length, ganancia };
  });
  return { netoHoy, horizontes };
}
