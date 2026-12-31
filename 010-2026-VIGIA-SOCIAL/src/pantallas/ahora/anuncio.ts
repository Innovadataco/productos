import { useState } from "react";
import type { EstadoAhora } from "../contrato/ahora";
import { anunciar, type Vista } from "./vista";

/**
 * El texto de la región de estado. Solo cambia cuando cambia lo que hay que decir; al cargar va vacío, y actualizar de
 * fondo no se dice. Tras un error, volver al mismo mensaje sí se dice: así se oye que la información volvió a estar bien.
 */
export function useAnuncio(estado: EstadoAhora, vista: Vista) {
  const actualizando = estado.tipo === "cargando" && estado.datos !== undefined;
  // Mientras actualiza, lo que hay que decir sigue siendo el mensaje.
  const actual = anunciar(actualizando ? { ...vista, aviso: null } : vista);
  const [memoria, setMemoria] = useState({ estado, sabido: actual, texto: "" });
  if (memoria.estado !== estado) {
    const callar = actualizando || actual === memoria.sabido;
    setMemoria(callar ? { ...memoria, estado } : { estado, sabido: actual, texto: actual });
  }

  /** Quien pide reintentar quiere oír el resultado, aunque sea el mismo fallo. */
  const olvidar = () => setMemoria((antes) => ({ ...antes, sabido: "", texto: "" }));

  return { texto: memoria.texto, olvidar };
}
