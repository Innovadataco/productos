/**
 * La renovación del acceso. La fila cuenta los envíos que pudieron llegar a X: se anota antes de enviar, solo
 * sale otro cuando el turno del anterior se soltó o venció, y nunca hay un tercero.
 */
import type { DesenlaceRenovacion } from "./desenlace";
import type { AjustesConexion } from "./tipos";
import { vencida } from "./transiciones";

/** El primero y un solo reintento. La columna lleva el mismo tope en su CHECK. */
export const ENVIOS_MAXIMOS = 2;

/** Unas cuatro horas de intentos seguidos, con la espera que se dobla. Uno solo (un 429) no corta nada. */
export const RECHAZOS_PARA_CORTAR = 8;

/** Con esos rechazos Y el acceso vencido hace más de esto, se deja de decir «conectada». Estar parada no corta. */
export const CORTE_SIN_RENOVAR_MS = 24 * 3_600_000;

export interface EstadoRenovacion {
  readonly envios: number;
  readonly turnoVenceEn: Date | null;
  readonly proximoEn: Date | null;
  /** Seguidos: X contestó sin gastar el permiso, o no se pudo armar el envío. */
  readonly rechazos: number;
  readonly accesoVenceEn: Date;
}

const porLlegar = (fecha: Date | null, ahora: Date): boolean => fecha !== null && !vencida(fecha, ahora);

export function pasoDeRenovacion(e: EstadoRenovacion, ahora: Date): "enviar" | "esperar" | "cortar" {
  if (porLlegar(e.turnoVenceEn, ahora)) return "esperar";
  if (e.envios >= ENVIOS_MAXIMOS) return "cortar";
  if (e.rechazos >= RECHAZOS_PARA_CORTAR && ahora.getTime() - e.accesoVenceEn.getTime() > CORTE_SIN_RENOVAR_MS) return "cortar";
  return porLlegar(e.proximoEn, ahora) ? "esperar" : "enviar";
}

export type TrasIntento =
  /** `espera`: la corta de «X no lo gastó» o la del reintento. */
  | {
      readonly accion: "soltar";
      readonly envios: number;
      readonly espera: "renovacion" | "reintento";
      /** Suma a los rechazos seguidos. */
      readonly rechazo: boolean;
    }
  /** Se deja de usar: `por_retirar` por `renovacion_incierta`. */
  | { readonly accion: "cortar" }
  | {
      readonly accion: "cerrar";
      readonly motivo: "caducada" | "permisos" | "renovacion_incompleta";
      readonly revisarEnX: boolean;
    };

const soltar = (
  envios: number,
  espera: "renovacion" | "reintento" = "renovacion",
  rechazo = false,
): TrasIntento => ({ accion: "soltar", envios, espera, rechazo });

/** `envios` incluye el que acaba de contestar. */
export function trasIntento(envios: number, d: DesenlaceRenovacion): TrasIntento {
  const reintento = envios >= ENVIOS_MAXIMOS;
  if (d.clase === "no_salio") return soltar(envios - 1);
  // No se llegó a armar: el envío anotado no gasta nada, pero cuenta como rechazo.
  if (d.clase === "sin_armar") return soltar(envios - 1, "renovacion", true);
  if (d.clase === "sin_gasto") return reintento ? { accion: "cortar" } : soltar(0, "renovacion", true);
  if (d.clase === "incierta") return reintento ? { accion: "cortar" } : soltar(envios, "reintento");
  // En el reintento, «caducada» es X rechazando el permiso viejo: quizá el primero sí entró.
  if (reintento && d.motivo === "caducada") return { accion: "cortar" };
  return { accion: "cerrar", motivo: d.motivo, revisarEnX: d.revisarEnX || reintento };
}

/** Lo que pida X se respeta hasta la espera máxima: un valor disparatado no deja la conexión sin renovar. */
export function volverARenovar(minima: Date, pedida: Date | undefined, ahora: Date, a: AjustesConexion): Date {
  if (!pedida || pedida <= minima) return minima;
  const tope = new Date(ahora.getTime() + a.esperaRenovacionMaxMs);
  return pedida < tope ? pedida : tope;
}

/** La espera tras un rechazo: se dobla con cada uno seguido. */
export function esperaDeRenovacion(rechazos: number, a: AjustesConexion): number {
  return Math.min(a.esperaRenovacionMs * 2 ** Math.max(rechazos - 1, 0), a.esperaRenovacionMaxMs);
}

/** Un envío sin resolver o un reintento que funcionó pueden haber dejado en X un permiso que nadie tiene. */
export function quedaDudaEnX(f: { revisarEnX: boolean; envios: number; permisoSobrante: boolean }): boolean {
  return f.revisarEnX || f.envios > 0 || f.permisoSobrante;
}
