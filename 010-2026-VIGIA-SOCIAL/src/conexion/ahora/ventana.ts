/** Los avisos de la ventana que hacen pedir antes de tiempo. */
import type { Ventana } from "./controlador";

export interface VentanaQueAvisa {
  addEventListener(tipo: "online", avisar: () => void): void;
  addEventListener(tipo: "pageshow", avisar: (evento: { readonly persisted: boolean }) => void): void;
  removeEventListener(tipo: "online", avisar: () => void): void;
  removeEventListener(tipo: "pageshow", avisar: (evento: { readonly persisted: boolean }) => void): void;
}

export function crearVentana(ventana: VentanaQueAvisa): Ventana {
  return {
    alVolverLaRed(avisar) {
      ventana.addEventListener("online", avisar);
      return () => ventana.removeEventListener("online", avisar);
    },
    alRestaurar(avisar) {
      const alMostrar = ({ persisted }: { readonly persisted: boolean }) => {
        if (persisted) avisar();
      };
      ventana.addEventListener("pageshow", alMostrar);
      return () => ventana.removeEventListener("pageshow", alMostrar);
    },
  };
}
