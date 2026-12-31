/** Los avisos de la ventana que hacen pedir antes de tiempo. */
import type { Ventana } from "./controlador";

export interface VentanaQueAvisa {
  readonly performance: { now(): number };
  addEventListener(tipo: "online", avisar: () => void): void;
  addEventListener(tipo: "pageshow" | "pagehide", avisar: (evento: { readonly persisted: boolean }) => void): void;
  removeEventListener(tipo: "online", avisar: () => void): void;
  removeEventListener(tipo: "pageshow" | "pagehide", avisar: (evento: { readonly persisted: boolean }) => void): void;
}

/** Solo cuando la página entera pasa por la memoria del navegador. */
function siPersiste(ventana: VentanaQueAvisa, tipo: "pageshow" | "pagehide", avisar: () => void): () => void {
  const alPasar = ({ persisted }: { readonly persisted: boolean }) => {
    if (persisted) avisar();
  };
  ventana.addEventListener(tipo, alPasar);
  return () => ventana.removeEventListener(tipo, alPasar);
}

export function crearVentana(ventana: VentanaQueAvisa): Ventana {
  return {
    alVolverLaRed(avisar) {
      ventana.addEventListener("online", avisar);
      return () => ventana.removeEventListener("online", avisar);
    },
    alCongelar: (avisar) => siPersiste(ventana, "pagehide", avisar),
    alRestaurar: (avisar) => siPersiste(ventana, "pageshow", avisar),
    abiertaHace: () => ventana.performance.now(),
  };
}
