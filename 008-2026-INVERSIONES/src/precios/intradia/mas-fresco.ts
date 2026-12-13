/**
 * El precio más fresco de una especie en el día: la última barra de 1 minuto (precio_intradia) o el último negocio de la meta de
 * Yahoo (precio_negocio). Puro: todo entra por parámetro. Descarta lo de otro día y lo del futuro; gana el instante mayor y, en un
 * empate, la barra (es el dato que ya se leía). Devuelve el punto elegido tal cual (precio, fuente, retraso y hora de traída).
 */
import type { Prisma } from "@prisma/client";
import { diaCot } from "./dia-cot";

export interface PuntoIntradia {
  readonly instante: Date;
  readonly precio: Prisma.Decimal;
  readonly fuente: string;
  readonly conRetraso: boolean;
  readonly traidoEn: Date;
}

/** ¿El punto es del día de Colombia `hoy` (medianoche UTC de su fecha) y ya pasó (no es posterior a `ahora`)? */
function valido(p: PuntoIntradia | null, hoy: Date, ahora: Date): p is PuntoIntradia {
  return p !== null && p.instante.getTime() <= ahora.getTime() && diaCot(p.instante.getTime()) === hoy.getTime();
}

export function masFresco(barra: PuntoIntradia | null, negocio: PuntoIntradia | null, hoy: Date, ahora: Date): PuntoIntradia | null {
  const b = valido(barra, hoy, ahora) ? barra : null;
  const n = valido(negocio, hoy, ahora) ? negocio : null;
  if (b === null) return n;
  if (n === null) return b;
  return n.instante.getTime() > b.instante.getTime() ? n : b;
}
