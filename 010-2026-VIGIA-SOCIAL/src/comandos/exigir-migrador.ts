import type { Transaccion } from "@/db/con-cliente";
import { ErrorComando } from "./errores";

/**
 * Los comandos corren como vs010_migrador y nada más: un superusuario saltaría la seguridad por fila y un comando
 * roto parecería sano. Se mira también `session_user`: asumir el rol no basta, se entra con él.
 */
export async function exigirMigrador(tx: Transaccion): Promise<void> {
  const [rol] = await tx.$queryRaw<Array<{ actual: string; sesion: string; rolsuper: boolean; rolbypassrls: boolean }>>`
    SELECT current_user::text AS actual, session_user::text AS sesion, rolsuper, rolbypassrls
    FROM pg_roles WHERE rolname = current_user`;
  const esMigrador = rol?.actual === "vs010_migrador" && rol.sesion === "vs010_migrador";
  if (!esMigrador || rol.rolsuper || rol.rolbypassrls) {
    throw new ErrorComando("Los comandos se conectan como vs010_migrador, sin superusuario ni BYPASSRLS.");
  }
}
