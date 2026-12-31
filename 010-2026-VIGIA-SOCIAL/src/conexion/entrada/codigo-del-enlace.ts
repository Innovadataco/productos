/**
 * El código del enlace, apartado antes de que arranque Next, que guarda la dirección con su fragmento y podría
 * reescribirla. Vive solo en esta variable: sin global, almacenamiento ni registro. Nada aquí lanza.
 */
import { RUTA_PRIMERA_VEZ } from "../../acceso/contrato";
import type { Ventana } from "./enlace";

let apartado: string | null = null;

export function apartarCodigo(ventana: Pick<Ventana, "location" | "history">): void {
  try {
    const { pathname, hash } = ventana.location;
    if (pathname !== RUTA_PRIMERA_VEZ || hash.length < 2) return;
    ventana.history.replaceState(ventana.history.state, "", RUTA_PRIMERA_VEZ);
    apartado = hash.slice(1);
  } catch {
    // Sin código aparte, la pantalla pide abrir otra vez el enlace.
  }
}

/** Solo lo entrega una vez. */
export function consumirCodigo(): string | null {
  const codigo = apartado;
  apartado = null;
  return codigo;
}
