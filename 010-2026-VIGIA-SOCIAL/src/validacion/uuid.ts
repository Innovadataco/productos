const FORMA_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** El valor no se repite en el mensaje: puede venir de fuera. */
export function exigirUuid(valor: string, que: string): void {
  if (typeof valor !== "string" || !FORMA_UUID.test(valor)) throw new Error(`El id de ${que} no es un uuid.`);
}
