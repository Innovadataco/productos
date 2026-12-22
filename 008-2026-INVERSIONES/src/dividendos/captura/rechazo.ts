/**
 * ¿El error es la base rechazando un DATO de dividendo_yahoo (y no una falta de permisos, la conexión caída o un esquema que falta)? Se reconoce por el
 * prefijo propio de los mensajes de sus disparadores («dividendo_yahoo: »), por el SQLSTATE de una restricción en `meta.code` (23514 CHECK, 23001
 * restrict) o por el código P2004 de Prisma. Un SQLSTATE suelto dentro del mensaje no cuenta. Nombrar la tabla NO basta: «permission denied for table dividendo_yahoo» también la nombra y no es un dato rechazado.
 */
const PREFIJO_DE_LOS_DISPARADORES = "dividendo_yahoo: ";
const SQLSTATE_DE_RESTRICCION = /\b(23514|23001)\b/;
const CODIGO_PRISMA_RESTRICCION = "P2004";

export function esRechazoDeDato(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const { code, meta } = error as { code?: unknown; meta?: unknown };
  const sqlstate = typeof meta === "object" && meta !== null ? String((meta as { code?: unknown }).code ?? "") : "";
  return code === CODIGO_PRISMA_RESTRICCION || SQLSTATE_DE_RESTRICCION.test(sqlstate) || error.message.includes(PREFIJO_DE_LOS_DISPARADORES);
}

/**
 * La causa de un rechazo de dato, por el TEXTO exacto de su disparador (el error real llega como un PrismaClientUnknownRequestError sin `code` ni `meta`, con el
 * mensaje dentro del texto): el tope de 5 valores distintos por evento, el tope de 2.000 filas de la especie, u otro (SIN_CLASIFICAR). No decide si el error es un
 * rechazo de dato: eso es `esRechazoDeDato`; un 25P02 u otro error de la base no trae estos textos y sigue sin clasificarse.
 */
export type CausaDelRechazo = "TOPE_VALORES_EVENTO" | "TOPE_FILAS_ESPECIE" | "SIN_CLASIFICAR";
export const MENSAJE_TOPE_VALORES_EVENTO = "dividendo_yahoo: demasiados valores para el mismo evento (tope 5)";
export const MENSAJE_TOPE_FILAS_ESPECIE = "dividendo_yahoo: demasiadas filas para la especie (tope 2000)";

export function causaDelRechazo(error: unknown): CausaDelRechazo {
  if (!(error instanceof Error)) return "SIN_CLASIFICAR";
  if (error.message.includes(MENSAJE_TOPE_VALORES_EVENTO)) return "TOPE_VALORES_EVENTO";
  return error.message.includes(MENSAJE_TOPE_FILAS_ESPECIE) ? "TOPE_FILAS_ESPECIE" : "SIN_CLASIFICAR";
}
