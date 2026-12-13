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
