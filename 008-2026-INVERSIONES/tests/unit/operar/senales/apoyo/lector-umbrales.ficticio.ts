/**
 * E3' T3 · la fila ficticia tal como la entrega `leerUmbralesSenales` (la única que lleva la marca A6), con una tabla INVENTADA (el doble está en lector-doble.ficticio.ts).
 */
import { leerUmbralesSenales, type UmbralesSenales } from "@/operar/senales/umbrales";
import { lectorDeFilaFicticia, type CambiosFila } from "./lector-doble.ficticio";

export { lectorDoble, VALORES_V1_FICTICIOS, type CambiosFila } from "./lector-doble.ficticio";

/** La fila ficticia tal como la entrega el lector (con su marca), con los cambios que pida la prueba. */
export async function filaDelLector(cambios: CambiosFila = {}): Promise<UmbralesSenales> {
  const fila = await leerUmbralesSenales(lectorDeFilaFicticia(cambios));
  if (fila === null) throw new Error("El doble del lector no devolvió fila.");
  return fila;
}
