/**
 * Comprueba con qué rol quedó la conexión antes de usarla: `session_user` y `current_user` iguales al esperado, sin
 * superusuario ni BYPASSRLS. Una URL cambiada de sitio (la del migrador o la del superusuario en DATABASE_URL) se
 * saltaría la seguridad por fila sin que nada más lo avisara. Ante la duda, falla.
 */
import type { PrismaClient } from "@prisma/client";
import { ErrorMostrable } from "@/errores";

export type RolDeBase = "vs010_app" | "vs010_agente" | "vs010_ingreso";

/** Nombra el rol esperado y nada más: ni la URL, ni la clave, ni el error de la base, que puede traerlas. */
export class RolInesperado extends ErrorMostrable {
  constructor(esperado: RolDeBase, motivo: string) {
    super(`La base no se usa: se esperaba el rol ${esperado} y ${motivo}.`);
    this.name = "RolInesperado";
  }
}

type Fila = { sesion: unknown; actual: unknown; superusuario: unknown; salta: unknown };

async function consultar(db: Pick<PrismaClient, "$queryRaw">, esperado: RolDeBase): Promise<Fila[]> {
  try {
    return await db.$queryRaw<Fila[]>`
      SELECT session_user::text AS sesion, current_user::text AS actual, rolsuper AS superusuario,
             rolbypassrls AS salta
      FROM pg_catalog.pg_roles WHERE rolname = current_user`;
  } catch {
    throw new RolInesperado(esperado, "no se pudo consultar la base");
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
}
