/** Los avisos de la ventana que hacen pedir antes de tiempo. */
import type { Ventana } from "./controlador";

export interface VentanaQueAvisa {
  readonly performance: { now(): number; readonly timeOrigin: number };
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

const CANAL = "vigia-salida";
type Canal = Pick<BroadcastChannel, "postMessage" | "close"> & { onmessage: (() => void) | null };

/** Un aviso entre pestañas del mismo navegador: no guarda nada. Un navegador viejo puede no tenerlo. */
const abrirCanal = (): Canal | null => (typeof BroadcastChannel === "undefined" ? null : (new BroadcastChannel(CANAL) as Canal));

export function crearVentana(ventana: VentanaQueAvisa): Ventana {
  /** El mismo para avisar y para oír: un canal no se oye a sí mismo. */
  let propio: Canal | null = null;
  return {
    alVolverLaRed(avisar) {
      ventana.addEventListener("online", avisar);
      return () => ventana.removeEventListener("online", avisar);
    },
    alCongelar: (avisar) => siPersiste(ventana, "pagehide", avisar),
    alRestaurar: (avisar) => siPersiste(ventana, "pageshow", avisar),
    // Con el equipo dormido, el cronómetro de algunos navegadores se detiene y la hora no.
    abiertaHace: () => Math.max(ventana.performance.now(), Date.now() - ventana.performance.timeOrigin),
    avisarSalida() {
      propio ??= abrirCanal();
      propio?.postMessage("salio");
    },
    alSalirEnOtra(avisar) {
      propio ??= abrirCanal();
      const canal = propio;
      if (canal) canal.onmessage = avisar;
      return () => {
        canal?.close();
        if (propio === canal) propio = null;
      };
    },
  };
}
