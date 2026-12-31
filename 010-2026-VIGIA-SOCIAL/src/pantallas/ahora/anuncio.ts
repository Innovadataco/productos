import { useState } from "react";
import type { EstadoAhora } from "../contrato/ahora";
import { anunciar, type Vista } from "./vista";

/**
 * El texto de la región de estado. Al cargar va vacío, para no leer dos veces lo que ya está escrito; desde el primer
 * cambio de estado dice lo que pasa.
 */
export function useAnuncio(estado: EstadoAhora, vista: Vista): string {
  const [visto, setVisto] = useState({ estado, cambio: false });
  if (visto.estado !== estado) setVisto({ estado, cambio: true });
  return visto.cambio ? anunciar(vista) : "";
}
