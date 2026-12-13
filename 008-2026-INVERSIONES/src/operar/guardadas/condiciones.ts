/**
 * D-038 · la línea de condiciones de la simulación guardada, tal como la ve el dueño bajo el número: especie · operación y cantidad ·
 * precio límite · precio usado con su fuente y su hora (Yahoo con su hora y su fecha; el cierre con su fecha). Pura.
 * El rótulo sigue la fuente VERIFICADA en el servidor (precio-usado.ts), no lo que dijo el cliente.
 */
import { Prisma } from "@prisma/client";
import { cantidadEs } from "@/plan/edicion/formato";
import { textoPesos } from "@/operar/simulador/textos";
import { fechaSimulacion } from "./formato";
import type { LadoGuardado, PrecioUsado } from "./tipos";

export interface EntradaCondiciones {
  readonly nemotecnico: string;
  readonly lado: LadoGuardado;
  readonly cantidad: bigint;
  readonly precioLimite: Prisma.Decimal;
  readonly precio: PrecioUsado;
}

const MEDIODIA_COT = "T12:00:00-05:00";

/** «12-mar-2027» de un día AAAA-MM-DD (sin hora). */
const diaEnPalabras = (dia: string): string => fechaSimulacion(new Date(`${dia}${MEDIODIA_COT}`)).slice(0, 11);

function precioUsadoDe(p: PrecioUsado): string {
  if (p.precio === null) return "sin precio usado (la especie no tiene cierre)";
  const pesos = textoPesos(new Prisma.Decimal(p.precio));
  // Falla cerrada: la fuente fija el rótulo y su dato; si falta, no se rotula como «escrito por usted».
  if (p.fuente === "YAHOO") {
    if (p.instanteBarra === null) throw new RangeError("Precio usado de Yahoo sin la hora de la barra.");
    return `precio usado ${pesos} (Yahoo, ${fechaSimulacion(new Date(p.instanteBarra))})`;
  }
  if (p.fuente === "ULTIMO_CIERRE") {
    if (p.fechaCierre === null) throw new RangeError("Precio usado del último cierre sin su fecha.");
    return `precio usado ${pesos} (último cierre del ${diaEnPalabras(p.fechaCierre)})`;
  }
  if (p.fuente === "ESCRITO_TRII") return `precio usado ${pesos} (escrito por usted en trii Pro)`;
  throw new RangeError("Fuente del precio usado desconocida o sin precio.");
}

export function textoCondiciones(e: EntradaCondiciones): string {
  const operacion = e.lado === "COMPRAR" ? "Comprar" : "Vender";
  const acciones = e.cantidad === 1n ? "acción" : "acciones";
  return [e.nemotecnico, `${operacion} ${cantidadEs(e.cantidad)} ${acciones}`, `precio límite ${textoPesos(e.precioLimite)}`, precioUsadoDe(e.precio)].join(" · ");
}
