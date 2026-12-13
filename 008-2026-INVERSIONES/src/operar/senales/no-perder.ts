/**
 * Señal 3 · precio para no perder (D-039 §1). Informativa, sin umbral; muestra una cifra, no una instrucción.
 * - En la compra: `equilibrioDeCompra` (el menor tick de venta que recupera lo pagado y las dos comisiones).
 * - En la venta: el menor tick con el que lo recibido neto de la comisión de venta recupera el costo de lo que se vende (el costo promedio
 *   YA trae la comisión de compra, así que entran las dos). Forma cerrada por rama de la tarifa y ajuste con el oráculo, como `menorQueCubre`.
 * La distancia se mide contra el precio de la orden: (precio − orden) / orden × 100.
 * Motivos de SIN_DATO: «TARIFA» (falta la del lado), «TARIFA_INVIABLE» (se come todo el valor), «AJUSTE_NO_CIERRA» (la búsqueda del tick agotó su tope),
 * «COSTO» (sin costo en la venta) y «CANTIDAD_SOBRE_LO_TENIDO» (vende más de lo que tiene).
 */
import type { Prisma } from "@prisma/client";
import { unTickMas, unTickMenos, alSiguienteTick } from "@/bolsa/tick";
import { equilibrioDeCompra, ErrorEquilibrio, ramasDeTarifa } from "@/operar/decision/equilibrio";
import { desgloseConTarifa } from "@/operar/simulador/tarifa";
import type { TarifaSimulada, TarifasVigentes } from "@/operar/simulador/tipos";
import { costoDeLaOrden, type CostoDeLaPosicion } from "./costo";
import { aDecimal, CIEN, exigirOrden, senalInformativa, senalSinDato, TOPE_AJUSTE, texto } from "./construir";
import type { SenalNoPerder, ValorNoPerder } from "./tipos";

type Decimal = Prisma.Decimal;

export type EntradaNoPerder =
  | { readonly lado: "COMPRA"; readonly cantidad: bigint; readonly precio: Decimal; readonly tarifas: TarifasVigentes }
  | { readonly lado: "VENTA"; readonly cantidad: bigint; readonly precio: Decimal; readonly tarifas: TarifasVigentes; readonly costo: CostoDeLaPosicion | null };

const valorDe = (equilibrio: Decimal, precioOrden: Decimal): ValorNoPerder => ({
  precio: texto(equilibrio),
  distanciaPct: texto(equilibrio.sub(precioOrden).mul(CIEN).div(precioOrden)),
});

/** El menor tick con neto(cantidad × precio) ≥ costo; si no hay, el motivo: la tarifa no deja recuperar nada (pendiente ≥ 1) o el ajuste no cierra. */
function precioQueRecupera(tarifa: TarifaSimulada, cantidad: bigint, costo: Decimal): Decimal | "TARIFA_INVIABLE" | "AJUSTE_NO_CIERRA" {
  const q = aDecimal(cantidad);
  const ramas = ramasDeTarifa(tarifa);
  if (ramas.some((r) => r.pendiente.gte(1))) return "TARIFA_INVIABLE";
  const neto = (p: Decimal): Decimal => {
    const v = q.mul(p);
    return v.sub(desgloseConTarifa(v, tarifa).total);
  };
  const cerrada = ramas.map((r) => costo.add(r.constante).div(aDecimal(1n).sub(r.pendiente)).div(q));
  let p = alSiguienteTick(cerrada.reduce((mayor, c) => (c.gt(mayor) ? c : mayor)));
  for (let pasos = 0; neto(p).lt(costo); pasos++) {
    if (pasos >= TOPE_AJUSTE) return "AJUSTE_NO_CIERRA";
    p = unTickMas(p);
  }
  for (let pasos = 0; ; pasos++) {
    const previo = unTickMenos(p);
    if (!previo.gt(0) || neto(previo).lt(costo)) return p;
    if (pasos >= TOPE_AJUSTE) return "AJUSTE_NO_CIERRA";
    p = previo;
  }
}

function enCompra(e: Extract<EntradaNoPerder, { lado: "COMPRA" }>): SenalNoPerder {
  try {
    const r = equilibrioDeCompra({ cantidad: e.cantidad, precioCompra: e.precio }, e.tarifas);
    return r.estado === "CALCULADO" ? senalInformativa("no-perder", valorDe(r.precioEquilibrio, e.precio)) : senalSinDato("no-perder", "TARIFA");
  } catch (error) {
    if (error instanceof ErrorEquilibrio && error.codigo === "TARIFA_INVIABLE") return senalSinDato("no-perder", "TARIFA_INVIABLE");
    throw error;
  }
}

function enVenta(e: Extract<EntradaNoPerder, { lado: "VENTA" }>): SenalNoPerder {
  const tarifa = e.tarifas.VENTA;
  if (tarifa === undefined) return senalSinDato("no-perder", "TARIFA");
  const costo = costoDeLaOrden(e.costo, e.cantidad);
  if (typeof costo === "string") return senalSinDato("no-perder", costo);
  const precio = precioQueRecupera(tarifa, e.cantidad, costo.deLoVendido);
  return typeof precio === "string" ? senalSinDato("no-perder", precio) : senalInformativa("no-perder", valorDe(precio, e.precio));
}

export function senalNoPerder(entrada: EntradaNoPerder): SenalNoPerder {
  exigirOrden(entrada.cantidad, entrada.precio);
  return entrada.lado === "COMPRA" ? enCompra(entrada) : enVenta(entrada);
}
