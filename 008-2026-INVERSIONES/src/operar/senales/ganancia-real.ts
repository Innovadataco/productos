/**
 * Señal 4 · ganancia real al vender (D-039 §1). Informativa, sin umbral.
 * - En la venta: lo neto que recibe (`resultadoDeVenta`, ya sin la comisión de venta) menos el costo de lo que vende: cantidad × costo
 *   promedio CON la comisión de compra (la misma cuenta de `practico/especie.ts`). Negativo = pérdida.
 * - En la compra: INFORMATIVA con el código NO_APLICA_EN_COMPRA (la vista pone las palabras); nunca «sin dato».
 * Sin la tarifa de alguno de los dos lados: SIN_DATO «TARIFA» (`resultadoDeVenta` pide las dos). Sin costo: SIN_DATO «COSTO». Si vende más de lo que tiene: SIN_DATO «CANTIDAD_SOBRE_LO_TENIDO».
 */
import type { Prisma } from "@prisma/client";
import { resultadoDeVenta } from "@/operar/decision/equilibrio";
import type { TarifasVigentes } from "@/operar/simulador/tipos";
import { costoDeLaOrden, type CostoDeLaPosicion } from "./costo";
import { exigirOrden, senalInformativa, senalSinDato, texto } from "./construir";
import type { SenalGananciaReal } from "./tipos";

type Decimal = Prisma.Decimal;

export type EntradaGananciaReal =
  | { readonly lado: "COMPRA"; readonly cantidad: bigint; readonly precio: Decimal; readonly tarifas: TarifasVigentes }
  | { readonly lado: "VENTA"; readonly cantidad: bigint; readonly precio: Decimal; readonly tarifas: TarifasVigentes; readonly costo: CostoDeLaPosicion | null };

export function senalGananciaReal(entrada: EntradaGananciaReal): SenalGananciaReal {
  const { cantidad, precio } = exigirOrden(entrada.cantidad, entrada.precio);
  if (entrada.lado === "COMPRA") return senalInformativa("ganancia-real", { aplica: false, nota: "NO_APLICA_EN_COMPRA" });
  const costo = costoDeLaOrden(entrada.costo, cantidad);
  if (typeof costo === "string") return senalSinDato("ganancia-real", costo);
  const r = resultadoDeVenta({ cantidad, precioVenta: precio, costoDeLotes: costo.deLoVendido }, entrada.tarifas);
  if (r.estado === "SIN_TARIFA") return senalSinDato("ganancia-real", "TARIFA");
  return senalInformativa("ganancia-real", {
    aplica: true,
    recibeNeto: texto(r.recibidoNeto),
    costoPromedio: texto(costo.promedio),
    costoDeLoVendido: texto(r.costoDeLotes),
    ganancia: texto(r.gananciaRealizada),
  });
}
