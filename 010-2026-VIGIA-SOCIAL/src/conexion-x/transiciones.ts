/**
 * La única fuente de qué pasos existen, quién los da y con qué motivo. El disparador de la base debe decir lo
 * mismo, y la prueba de la base recorrerá `TRANSICIONES`.
 */
import type { ResultadoRetiro } from "@/x/oauth";
import type { MotivoX } from "./contrato";
import type { AjustesConexion, EstadoFila, RolX } from "./tipos";

export interface Transicion {
  readonly rol: RolX;
  readonly de: EstadoFila;
  readonly a: EstadoFila;
  /** Vacía: el paso no lleva motivo, o (al cerrar `por_retirar`) conserva el que tenía. */
  readonly motivos: readonly MotivoX[];
}

const paso = (rol: RolX, de: EstadoFila, a: EstadoFila, ...motivos: MotivoX[]): Transicion =>
  Object.freeze({ rol, de, a, motivos: Object.freeze(motivos) });

export const TRANSICIONES: readonly Transicion[] = Object.freeze([
  paso("web", "canjeando", "identificando"),
  paso(
    "web", "canjeando", "cerrada",
    "codigo_rechazado", "x_no_disponible", "configuracion", "permisos", "canje_incompleto", "canje_incierto",
  ),
  paso("agente", "canjeando", "cerrada", "canje_incierto"),
  paso("migrador", "canjeando", "cerrada", "baja", "pedido"),
  paso("agente", "identificando", "por_confirmar"),
  paso(
    "agente", "identificando", "por_retirar",
    "sin_saldo", "sin_configurar", "no_se_supo_la_cuenta", "cuenta_distinta", "sin_respuesta",
  ),
  paso("web", "identificando", "por_retirar", "pedido", "sin_respuesta"),
  paso("migrador", "identificando", "por_retirar", "baja", "pedido"),
  paso("web", "por_confirmar", "vigente"),
  paso("web", "por_confirmar", "por_retirar", "rechazada", "sin_respuesta"),
  paso("agente", "por_confirmar", "por_retirar", "sin_respuesta"),
  paso("migrador", "por_confirmar", "por_retirar", "baja", "pedido"),
  paso("web", "vigente", "por_retirar", "pedido"),
  paso("agente", "vigente", "por_retirar", "renovacion_incierta"),
  paso("migrador", "vigente", "por_retirar", "baja", "pedido"),
  paso("agente", "vigente", "cerrada", "caducada", "permisos", "renovacion_incompleta"),
  paso("agente", "por_retirar", "cerrada"),
  paso("migrador", "por_retirar", "cerrada"),
]);

const buscar = (rol: RolX, de: EstadoFila, a: EstadoFila): Transicion | undefined =>
  TRANSICIONES.find((t) => t.rol === rol && t.de === de && t.a === a);

export function pasoPermitido(rol: RolX, de: EstadoFila, a: EstadoFila): boolean {
  return buscar(rol, de, a) !== undefined;
}

export function motivoPermitido(rol: RolX, de: EstadoFila, a: EstadoFila, motivo: MotivoX | null): boolean {
  const t = buscar(rol, de, a);
  if (!t) return false;
  return motivo === null ? t.motivos.length === 0 : t.motivos.includes(motivo);
}

/** A dónde va una fila cuyo plazo venció; `null`: ese estado no vence. */
export function pasoPorVencimiento(estado: EstadoFila): { readonly a: EstadoFila; readonly motivo: MotivoX } | null {
  switch (estado) {
    case "canjeando":
      return { a: "cerrada", motivo: "canje_incierto" };
    case "identificando":
    case "por_confirmar":
      return { a: "por_retirar", motivo: "sin_respuesta" };
    case "vigente":
    case "por_retirar":
    case "cerrada":
      return null;
  }
}

export function vencida(venceEn: Date | null, ahora: Date): boolean {
  return venceEn !== null && venceEn.getTime() <= ahora.getTime();
}

export function esperaDeRetiro(intentos: number, a: AjustesConexion): number {
  return Math.min(a.esperaRetiroMinMs * 2 ** Math.max(intentos - 1, 0), a.esperaRetiroMaxMs);
}

/** Un acceso ya vencido que X no deja retirar no cuenta: ya no sirve. La renovación sí tiene que caer. */
export function retiroHecho(r: Pick<ResultadoRetiro, "acceso" | "renovacion">, accesoVenceEn: Date, ahora: Date): boolean {
  return r.renovacion && (r.acceso || vencida(accesoVenceEn, ahora));
}
