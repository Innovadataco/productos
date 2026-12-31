/** Parámetros de la vitrina, contra lista cerrada: lo desconocido o repetido cae en calma y animada. */
import { ESTADOS_ESFERA, type EstadoEsfera } from "@/pantallas/esfera/tipos";

export function quietaDeVitrina(valor: string | readonly string[] | undefined): boolean {
  return valor === "1";
}

export function estadoDeVitrina(valor: string | readonly string[] | undefined): EstadoEsfera {
  return ESTADOS_ESFERA.find((estado) => estado === valor) ?? "calma";
}
