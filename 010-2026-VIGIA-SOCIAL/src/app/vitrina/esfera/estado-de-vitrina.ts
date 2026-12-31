/** Lista cerrada de `?estado=`: lo desconocido o repetido cae en calma. */
import type { EstadoEsfera } from "@/pantallas/esfera/tipos";

export const ESTADOS_DE_VITRINA: readonly EstadoEsfera[] = ["calma", "alerta", "pensando"];

export function estadoDeVitrina(valor: string | readonly string[] | undefined): EstadoEsfera {
  return ESTADOS_DE_VITRINA.find((estado) => estado === valor) ?? "calma";
}
