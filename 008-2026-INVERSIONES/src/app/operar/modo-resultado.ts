/**
 * Qué muestra el resultado del simulador de /operar: «La acción sola» (por omisión: el titular, el resumen, los datos, el precio límite, la
 * tabla de precios, la historia y la proyección de la acción) o «Con mi plan y portafolio» (todo lo de antes). Es solo presentación: se guarda
 * en el navegador (`localStorage`) y, si no se puede leer o trae cualquier otra cosa, vale «La acción sola». Sin imports: lo usa el cliente.
 */
export type Modo = "accion" | "portafolio";

export const MODO_POR_OMISION: Modo = "accion";
export const CLAVE_MODO = "inv008.operar.modoResultado";

const esModo = (v: unknown): v is Modo => v === "accion" || v === "portafolio";

/** El modo guardado; cualquier falla (sin almacenamiento, permiso, un valor que no es un modo) da «La acción sola». */
export function leerModo(): Modo {
  try {
    const v = localStorage.getItem(CLAVE_MODO);
    return esModo(v) ? v : MODO_POR_OMISION;
  } catch {
    return MODO_POR_OMISION;
  }
}

/** Guarda el modo; si el navegador no deja (modo privado, cuota), no pasa nada: el modo vale en pantalla. */
export function guardarModo(modo: Modo): void {
  try {
    localStorage.setItem(CLAVE_MODO, modo);
  } catch {
    // Sin almacenamiento: el modo sigue en el estado de la pantalla.
  }
}
