/**
 * El error propio de la base (0059) cuando el pase no es de una sesión en uso. Prisma 5.22 lo muestra distinto según la
 * consulta: en una cruda, `P2010` con el código en `meta`; en una de modelo, solo dentro del texto del mensaje.
 */
export const CODIGO_SESION_SIN_USO = "VS001";

const EN_CONSULTA_DE_MODELO = `PostgresError { code: "${CODIGO_SESION_SIN_USO}"`;

export function esSesionSinUso(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const { code, meta } = error as { code?: unknown; meta?: { code?: unknown } };
  if (code === "P2010") return meta?.code === CODIGO_SESION_SIN_USO;
  return error.message.includes(EN_CONSULTA_DE_MODELO);
}
