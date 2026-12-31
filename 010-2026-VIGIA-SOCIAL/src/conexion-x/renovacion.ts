/**
 * La renovación del acceso. La fila cuenta los envíos que pudieron llegar a X: se anota antes de enviar, solo
 * sale otro cuando el turno del anterior se soltó o venció, y nunca hay un tercero.
 */
import type { DesenlaceRenovacion } from "./desenlace";
import { vencida } from "./transiciones";

/** El primero y un solo reintento. La columna lleva el mismo tope en su CHECK. */
export const ENVIOS_MAXIMOS = 2;

export interface EstadoRenovacion {
  readonly envios: number;
  readonly turnoVenceEn: Date | null;
  readonly proximoEn: Date | null;
}

const porLlegar = (fecha: Date | null, ahora: Date): boolean => fecha !== null && !vencida(fecha, ahora);

export function pasoDeRenovacion(e: EstadoRenovacion, ahora: Date): "enviar" | "esperar" | "cortar" {
  if (porLlegar(e.turnoVenceEn, ahora)) return "esperar";
  if (e.envios >= ENVIOS_MAXIMOS) return "cortar";
  return porLlegar(e.proximoEn, ahora) ? "esperar" : "enviar";
}

export type TrasIntento =
  /** `espera`: la corta de «X no lo gastó» o la del reintento. */
  | { readonly accion: "soltar"; readonly envios: number; readonly espera: "renovacion" | "reintento" }
  /** Se deja de usar: `por_retirar` por `renovacion_incierta`. */
  | { readonly accion: "cortar" }
  | {
      readonly accion: "cerrar";
      readonly motivo: "caducada" | "permisos" | "renovacion_incompleta";
      readonly revisarEnX: boolean;
    };

const soltar = (envios: number, espera: "renovacion" | "reintento" = "renovacion"): TrasIntento => ({
  accion: "soltar",
  envios,
  espera,
});

/** `envios` incluye el que acaba de contestar. */
export function trasIntento(envios: number, d: DesenlaceRenovacion): TrasIntento {
  const reintento = envios >= ENVIOS_MAXIMOS;
  if (d.clase === "no_salio") return soltar(envios - 1);
  if (d.clase === "sin_gasto") return reintento ? { accion: "cortar" } : soltar(0);
  if (d.clase === "incierta") return reintento ? { accion: "cortar" } : soltar(envios, "reintento");
  // En el reintento, «caducada» es X rechazando el permiso viejo: quizá el primero sí entró.
  if (reintento && d.motivo === "caducada") return { accion: "cortar" };
  return { accion: "cerrar", motivo: d.motivo, revisarEnX: d.revisarEnX || reintento };
}

/** Un envío sin resolver o un reintento que funcionó pueden haber dejado en X un permiso que nadie tiene. */
export function quedaDudaEnX(f: { revisarEnX: boolean; envios: number; permisoSobrante: boolean }): boolean {
  return f.revisarEnX || f.envios > 0 || f.permisoSobrante;
}
