import { ErrorMostrable } from "@/errores";

const FORMA_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function esUuid(valor: unknown): valor is string {
  return typeof valor === "string" && FORMA_UUID.test(valor);
}

/** El valor no se repite en el mensaje: puede venir de fuera. */
export function exigirUuid(valor: string, que: string): void {
  if (!esUuid(valor)) throw new ErrorMostrable(`El id de ${que} no es un uuid.`);
}
