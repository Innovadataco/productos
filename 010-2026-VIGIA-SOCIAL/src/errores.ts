/** Un fallo previsto, con un mensaje propio que se puede mostrar tal cual: sin datos de fuera ni claves. */
export class ErrorMostrable extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "ErrorMostrable";
  }
}

const NOMBRE_DE_CLASE = /^[A-Za-z]{1,60}$/;

/**
 * Lo que se puede escribir de un error cualquiera: el mensaje, solo si es propio; de los demás, la clase, porque su
 * mensaje puede traer una URL con su clave.
 */
export function motivoMostrable(error: unknown): string {
  if (error instanceof ErrorMostrable) return error.message;
  if (!(error instanceof Error)) return "error desconocido";
  const clase = error.constructor.name;
  return `error no previsto (${NOMBRE_DE_CLASE.test(clase) ? clase : "Error"})`;
}
