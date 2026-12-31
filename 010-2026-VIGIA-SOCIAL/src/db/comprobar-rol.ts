/**
 * Comprueba con qué rol quedó la conexión antes de usarla: `session_user` y `current_user` iguales al esperado, sin
 * superusuario ni BYPASSRLS, y sin membresías en ningún sentido (con `SET ROLE` un rol tomaría lo del otro). Una URL
 * cambiada de sitio (la del migrador o la del superusuario en DATABASE_URL) se saltaría la seguridad por fila sin que
 * nada más lo avisara. Ante la duda, falla.
 */
import type { PrismaClient } from "@prisma/client";
import { ErrorMostrable } from "@/errores";

export type RolDeBase = "vs010_app" | "vs010_agente" | "vs010_ingreso";

/** Nombra el rol esperado y el motivo: nunca la URL, la clave ni el texto del error de la base, que puede traerlas. */
export class RolInesperado extends ErrorMostrable {
  constructor(esperado: RolDeBase, motivo: string) {
    super(`La base no se usa: se esperaba el rol ${esperado} y ${motivo}.`);
    this.name = "RolInesperado";
  }
}

type Fila = { sesion: unknown; actual: unknown; superusuario: unknown; salta: unknown; membresias: unknown };

const CODIGO_DE_PRISMA = /^P\d{4}$/;

/**
 * « (P1001)» si el error de Prisma trae un código con esa forma; si no, nada. Es lo único que se toma del error: separa
 * una clave mala de una base caída sin arrastrar su texto, que puede traer la URL.
 */
export function codigoEntreParentesis(error: unknown): string {
  // Al conectar, Prisma lo llama `errorCode`; en una consulta, `code`.
  const { code, errorCode } = (error ?? {}) as { code?: unknown; errorCode?: unknown };
  const codigo = [code, errorCode].find((c): c is string => typeof c === "string" && CODIGO_DE_PRISMA.test(c));
  return codigo ? ` (${codigo})` : "";
}

async function consultar(db: Pick<PrismaClient, "$queryRaw">, esperado: RolDeBase): Promise<Fila[]> {
  try {
    return await db.$queryRaw<Fila[]>`
      SELECT session_user::text AS sesion, current_user::text AS actual, r.rolsuper AS superusuario,
             r.rolbypassrls AS salta,
             EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members AS m WHERE r.oid IN (m.member, m.roleid)) AS membresias
      FROM pg_catalog.pg_roles AS r WHERE r.rolname = current_user`;
  } catch (error) {
    throw new RolInesperado(esperado, `no se pudo consultar la base${codigoEntreParentesis(error)}`);
  }
}

export async function comprobarRol(db: Pick<PrismaClient, "$queryRaw">, esperado: RolDeBase): Promise<void> {
  const filas = await consultar(db, esperado);
  const fila = Array.isArray(filas) && filas.length === 1 ? filas[0] : undefined;
  if (!fila) throw new RolInesperado(esperado, "la respuesta de la base no tiene la forma acordada");
  if (fila.sesion !== esperado || fila.actual !== esperado) {
    throw new RolInesperado(esperado, "la conexión es de otro rol");
  }
  if (fila.superusuario !== false || fila.salta !== false) {
    throw new RolInesperado(esperado, "el rol conectado puede saltarse la seguridad por fila");
  }
  if (fila.membresias !== false) throw new RolInesperado(esperado, "el rol conectado tiene membresías");
}
