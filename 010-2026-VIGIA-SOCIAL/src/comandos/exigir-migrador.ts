import type { Transaccion } from "@/db/con-cliente";
import { ErrorComando } from "./errores";

/**
 * Los comandos corren como vs010_migrador y nada más: un superusuario saltaría la seguridad por fila y un comando
 * roto parecería sano.
 */
export async function exigirMigrador(tx: Transaccion): Promise<void> {
  const [rol] = await tx.$queryRaw<Array<{ actual: string; rolsuper: boolean; rolbypassrls: boolean }>>`
    SELECT current_user::text AS actual, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`;
  if (rol?.actual !== "vs010_migrador" || rol.rolsuper || rol.rolbypassrls) {
    throw new ErrorComando("Los comandos se conectan como vs010_migrador, sin superusuario ni BYPASSRLS.");
  }
}
