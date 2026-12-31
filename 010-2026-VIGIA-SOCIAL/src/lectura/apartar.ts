/**
 * Una publicación que no puede guardarse se aparta: si no, tumba la página entera y se vuelve a pagar sin fin.
 * Decide lo que es la fila, comprobado antes de tocar la llave o la base: un fallo de ellas nunca aparta nada.
 */
import { ErrorMostrable } from "@/errores";
import { esId } from "@/x/esquema";

/** Clase cerrada: es lo único que se anota de una apartada. */
export type MotivoApartada = "id_invalido" | "fecha_fuera_de_rango";

/**
 * La base recibe los años 1 a 9999. Al de creación se le deja el último libre: la huella vence días después.
 */
const ANIO_MINIMO = 1;
const ANIO_MAXIMO_DE_CREACION = 9998;

/** Sin un id válido no hay ni huella que calcular. */
export const defectoDeId = (xId: string): MotivoApartada | null => (esId(xId) ? null : "id_invalido");

export function defectoDeCreada(creadaEn: Date): MotivoApartada | null {
  const anio = creadaEn.getUTCFullYear();
  return anio >= ANIO_MINIMO && anio <= ANIO_MAXIMO_DE_CREACION ? null : "fecha_fuera_de_rango";
}

export function exigirPlazos(plazos: readonly (Date | null)[]): void {
  if (plazos.some((p) => p !== null && Number.isNaN(p.getTime()))) {
    throw new ErrorMostrable("No se pudo calcular un plazo de la publicación.");
  }
}
