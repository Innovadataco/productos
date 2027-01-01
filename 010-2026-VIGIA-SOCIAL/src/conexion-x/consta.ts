/**
 * Lee lo que consta sobre un permiso retirado, en su fila o en el detalle que quedó en la auditoría.
 * «vivo»: lo último que se supo es que X lo aceptaba. Ante cualquier duda, «no_se_sabe»: nunca se da por muerto.
 */
import { sirve } from "./constancia";
import type { EstadoFila } from "./tipos";

export type Consta = "vivo" | "comprobado" | "no_se_sabe";

export interface FilaQueConsta {
  readonly estado: EstadoFila;
  readonly revisarEnX: boolean;
  /** El último estado HTTP de la comprobación. */
  readonly comprobacionEstado: number | null;
}

const NO_ACEPTADO = 401;

export function constaDeFila({ estado, revisarEnX, comprobacionEstado }: FilaQueConsta): Consta {
  if (sirve(comprobacionEstado)) return "vivo";
  const muerto = estado === "cerrada" && !revisarEnX && comprobacionEstado === NO_ACEPTADO;
  return muerto ? "comprobado" : "no_se_sabe";
}

/** El detalle es JSON de la base: se mira campo a campo. Sin ellos (anterior a la 0053) no se sabe. */
export function constaDeDetalle(detalle: unknown): Consta {
  if (typeof detalle !== "object" || detalle === null || Array.isArray(detalle)) return "no_se_sabe";
  const campos = detalle as Record<string, unknown>;
  const { revisar_en_x: revisar, comprobacion_estado: estado, comprobacion_en: en } = campos;
  if (!Number.isInteger(estado) || typeof en !== "string" || Number.isNaN(Date.parse(en))) return "no_se_sabe";
  if (typeof revisar !== "boolean") return "no_se_sabe";
  // Lo que se audita con estos campos es un cierre, o lo que la baja borra a revisar.
  return constaDeFila({ estado: "cerrada", revisarEnX: revisar, comprobacionEstado: estado as number });
}
