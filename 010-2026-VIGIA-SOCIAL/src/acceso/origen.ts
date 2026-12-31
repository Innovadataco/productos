import "server-only";
import { leerConfiguracionDeAcceso } from "@/config/acceso";

/** Igualdad exacta con VIGIA_ORIGEN. Sin Origin, con "null" o sin configuración válida: false. */
export function origenPermitido(origen: string | null): boolean {
  try {
    const configuracion = leerConfiguracionDeAcceso(process.env);
    return configuracion.estado === "lista" && origen === configuracion.origen;
  } catch {
    // Una configuración inválida ya impide arrancar la web; si aun así se llega aquí, no se admite a nadie.
    return false;
  }
}
