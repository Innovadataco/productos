/**
 * Comprueba con qué rol quedó la conexión antes de usarla: `session_user` y `current_user` iguales al esperado, sin
 * superusuario ni BYPASSRLS, sin membresías en ningún sentido (con `SET ROLE` un rol tomaría lo del otro) y con los
 * candados por nombre que le tocan, ni uno más (una base nueva se los da a todos) ni uno menos. Una URL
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

type Fila = { sesion: unknown; actual: unknown; superusuario: unknown; salta: unknown; membresias: unknown; candados: unknown };

/** La web y el ingreso, ninguna; el agente, solo la de transacción. Las concede scripts/preparar-base.mjs. */
const CANDADOS_QUE_LE_TOCAN: Record<RolDeBase, string> = {
  vs010_app: "",
  vs010_ingreso: "",
  vs010_agente: "pg_advisory_xact_lock(bigint)",
};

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
             EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members AS m WHERE r.oid IN (m.member, m.roleid)) AS membresias,
             EXISTS (SELECT 1 FROM pg_catalog.pg_proc AS p
               WHERE p.pronamespace = 'pg_catalog'::pg_catalog.regnamespace
                 AND p.proname LIKE '%advisory%' AND p.proname NOT LIKE '%unlock%'
                 AND pg_catalog.has_function_privilege(p.oid, 'EXECUTE')
                   <> (p.oid::pg_catalog.regprocedure::text = ${CANDADOS_QUE_LE_TOCAN[esperado]}::text)) AS candados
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
  if (fila.candados !== false) {
    throw new RolInesperado(esperado, "los candados que puede tomar el rol conectado no son los suyos: corra scripts/preparar-base.mjs");
  }
}
