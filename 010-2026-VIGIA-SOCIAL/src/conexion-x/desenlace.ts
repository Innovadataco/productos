/** Del error de X a lo que se anota. Ante un error que no se reconoce, lo peor: incierto. */
import {
  ErrorXAutorizacionCaducada,
  ErrorXAutorizacionRechazada,
  ErrorXCanjeIncompleto,
  ErrorXConfiguracion,
  ErrorXLimite,
  ErrorXNoDisponible,
  ErrorXPermisosIndebidos,
  ErrorXPeticionRechazada,
  ErrorXRenovacionIncompleta,
} from "@/x/errores";
import type { MotivoX } from "./contrato";

export interface Cierre {
  readonly motivo: MotivoX;
  /** No consta que en X no haya quedado un permiso vivo. */
  readonly revisarEnX: boolean;
}

export type DesenlaceRenovacion =
  /** La petición no llegó a salir. */
  | { readonly clase: "no_salio" }
  /** No se pudo armar el envío (el sobre no abre). */
  | { readonly clase: "sin_armar" }
  /** X contestó sin gastar el permiso. */
  | { readonly clase: "sin_gasto"; readonly volverEn?: Date }
  /** No se sabe si X gastó el permiso. */
  | { readonly clase: "incierta" }
  | {
      readonly clase: "cerrar";
      readonly motivo: "caducada" | "permisos" | "renovacion_incompleta";
      readonly revisarEnX: boolean;
    };

// Lo que se retira al canjear o al renovar no se comprueba: aunque X lo confirme, hay que revisar en X.
const cierre = (motivo: MotivoX, revisarEnX = false): Cierre => Object.freeze({ motivo, revisarEnX });

export function trasCanje(error: unknown): Cierre {
  if (error instanceof ErrorXAutorizacionRechazada) return cierre("codigo_rechazado");
  if (error instanceof ErrorXConfiguracion) return cierre("configuracion");
  if (error instanceof ErrorXPermisosIndebidos) return cierre("permisos", true);
  if (error instanceof ErrorXCanjeIncompleto) return cierre("canje_incompleto", true);
  if (
    error instanceof ErrorXNoDisponible ||
    error instanceof ErrorXLimite ||
    error instanceof ErrorXPeticionRechazada
  ) {
    return cierre("x_no_disponible");
  }
  return cierre("canje_incierto", true);
}

export function trasRenovar(error: unknown): DesenlaceRenovacion {
  const cerrar = (motivo: "caducada" | "permisos" | "renovacion_incompleta", revisarEnX = false) =>
    Object.freeze({ clase: "cerrar" as const, motivo, revisarEnX });
  if (error instanceof ErrorXNoDisponible) return Object.freeze({ clase: "no_salio" });
  if (error instanceof ErrorXLimite) return Object.freeze({ clase: "sin_gasto", volverEn: error.volverEn });
  if (error instanceof ErrorXPeticionRechazada || error instanceof ErrorXConfiguracion) {
    return Object.freeze({ clase: "sin_gasto" });
  }
  if (error instanceof ErrorXAutorizacionCaducada) return cerrar("caducada");
  if (error instanceof ErrorXPermisosIndebidos) return cerrar("permisos", true);
  if (error instanceof ErrorXRenovacionIncompleta) return cerrar("renovacion_incompleta", true);
  return Object.freeze({ clase: "incierta" });
}
