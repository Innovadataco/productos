/**
 * Una publicación que no puede guardarse se aparta: si no, tumba la página entera y se vuelve a pagar sin fin.
 * Decide lo que es la fila, comprobado antes de tocar la llave o la base: un fallo de ellas nunca aparta nada.
 */
import { esId } from "@/x/esquema";

/** Clase cerrada: es lo único que se anota de una apartada. */
export type MotivoApartada = "id_invalido" | "fecha_fuera_de_rango";

/** Los años que la base recibe: fuera de ellos la fecha ya ni se escribe en el formato que entiende. */
const ANIO_MINIMO = 1;
const ANIO_MAXIMO = 9999;

const cabe = (fecha: Date): boolean => {
  const anio = fecha.getUTCFullYear();
  return anio >= ANIO_MINIMO && anio <= ANIO_MAXIMO;
};

/** Sin un id válido no hay ni huella que calcular. */
export const defectoDeId = (xId: string): MotivoApartada | null => (esId(xId) ? null : "id_invalido");

export const defectoDeFechas = (fechas: readonly (Date | null)[]): MotivoApartada | null =>
  fechas.every((f) => f === null || cabe(f)) ? null : "fecha_fuera_de_rango";
