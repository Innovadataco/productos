/** Si la página se ve. Safari, al volver desde su caché de páginas, avisa con `pageshow` y `persisted`. */
import type { Visibilidad } from "../../pantallas/entrada/puertos";

export interface VentanaQueVuelve {
  addEventListener(tipo: "pageshow", avisar: (evento: { readonly persisted: boolean }) => void): void;
  removeEventListener(tipo: "pageshow", avisar: (evento: { readonly persisted: boolean }) => void): void;
}

export interface DocumentoVisible {
  readonly visibilityState: DocumentVisibilityState;
  addEventListener(tipo: "visibilitychange", avisar: () => void): void;
  removeEventListener(tipo: "visibilitychange", avisar: () => void): void;
}

export function crearVisibilidad(ventana: VentanaQueVuelve, documento: DocumentoVisible): Visibilidad {
  return {
    visible: () => documento.visibilityState === "visible",
    alCambiar(avisar) {
      const alVolver = ({ persisted }: { readonly persisted: boolean }) => {
        if (persisted) avisar();
      };
      documento.addEventListener("visibilitychange", avisar);
      ventana.addEventListener("pageshow", alVolver);
      return () => {
        documento.removeEventListener("visibilitychange", avisar);
        ventana.removeEventListener("pageshow", alVolver);
      };
    },
  };
}
