/** Lo único que se anota de un error: su clase y, si tiene forma de código, su código. Nunca el mensaje. */

/** Códigos de Prisma, SQLSTATE y de Node: mayúsculas y cifras. Lo demás podría traer datos. */
const CODIGO = /^[A-Z0-9_]{2,32}$/;

const campo = (valor: unknown, clave: string): unknown =>
  typeof valor === "object" && valor !== null ? (valor as Record<string, unknown>)[clave] : undefined;

export function datosDeError(error: unknown): { readonly error: string; readonly codigo?: string } {
  const clase = error instanceof Error ? error.constructor.name : typeof error;
  // En una consulta a mano, Prisma deja el SQLSTATE en `meta.code` y su propio código en `code`.
  const codigo = [campo(campo(error, "meta"), "code"), campo(error, "code")].find(
    (c): c is string => typeof c === "string" && CODIGO.test(c),
  );
  return codigo === undefined ? { error: clase } : { error: clase, codigo };
}
