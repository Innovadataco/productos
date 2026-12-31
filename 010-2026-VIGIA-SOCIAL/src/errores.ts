/** Un fallo previsto, con un mensaje propio que se puede mostrar tal cual: sin datos de fuera ni claves. */
export class ErrorMostrable extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "ErrorMostrable";
  }
}

const SIN_DATOS = "error desconocido";
const NOMBRE_DE_CLASE = /^[A-Za-z]{1,60}$/;
/** Los del sistema y de Node: `ECONNREFUSED`, `ERR_MODULE_NOT_FOUND`. */
const CODIGO = /^[A-Z][A-Z0-9_]{1,40}$/;

const siCumple = (valor: unknown, forma: RegExp): string | undefined =>
  typeof valor === "string" && forma.test(valor) ? valor : undefined;

/**
 * Lo que se puede escribir de un error cualquiera: el mensaje, solo si es propio; de los demás, la clase y el código,
 * porque su mensaje puede traer una URL con su clave. No lanza: la usa quien está terminando el proceso.
 */
export function motivoMostrable(error: unknown): string {
  try {
    return describir(error);
  } catch {
    return SIN_DATOS;
  }
}

function describir(error: unknown): string {
  if (error instanceof ErrorMostrable) {
    const { message } = error as { message: unknown };
    return typeof message === "string" ? message : SIN_DATOS;
  }
  if (!(error instanceof Error)) return SIN_DATOS;
  const { constructor, code } = error as { constructor?: { name?: unknown } | null; code?: unknown };
  const datos = [siCumple(constructor?.name, NOMBRE_DE_CLASE) ?? "Error", siCumple(code, CODIGO)];
  return `error no previsto (${datos.filter(Boolean).join(", ")})`;
}
