/**
 * El pico de alerta del cliente de la transacción. La regla (un pico, un aviso) vive en la base, en una sola llamada:
 * dos agentes a la vez no avisan dos veces. Solo el agente la ejecuta.
 */
import type { Transaccion } from "@/db/con-cliente";

export type NivelAnotado = "abierto" | "sigue" | "cerrado" | "nada";

export interface Anotacion {
  /** Lo de `nivelDe()`; `null`: no se puede decir. */
  readonly nivel: "alerta" | "calma" | null;
  /** Minutos sin alerta para que la calma cierre el pico. */
  readonly calmaMin: number;
  /** Minutos sin alerta para cerrarlo sea cual sea el nivel. */
  readonly cierreMin: number;
}

export async function anotarNivel(tx: Transaccion, { nivel, calmaMin, cierreMin }: Anotacion): Promise<NivelAnotado> {
  const [fila] = await tx.$queryRaw<Array<{ hecho: NivelAnotado }>>`
    SELECT public.vs010_aviso_pico_anotar(${nivel}::text, ${calmaMin}::int, ${cierreMin}::int) AS hecho`;
  if (!fila) throw new Error("La base no dijo qué anotó del aviso.");
  return fila.hecho;
}

/** Borra lo de más de 30 días. Devuelve cuántas filas. */
export async function purgarCola(tx: Transaccion): Promise<number> {
  const [fila] = await tx.$queryRaw<Array<{ borradas: number }>>`
    SELECT public.vs010_aviso_cola_purgar() AS borradas`;
  return fila?.borradas ?? 0;
}
