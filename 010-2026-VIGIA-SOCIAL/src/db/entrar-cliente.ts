/**
 * Entrada de un usuario a un cliente: miembro, o administrador de IDC (queda auditada siempre,
 * sea o no miembro). Corre y CONFIRMA en su propia transacción; el trabajo va después, en `conCliente`. Así un ROLLBACK del trabajo no borra la huella.
 * No se llama desde dentro de otra transacción.
 *
 * La función exige que el usuario sea el activo: se fija `app.usuario_id` solo para esta transacción.
 */
import type { PrismaClient } from "@prisma/client";
import { exigirUuid } from "@/validacion/uuid";
import { baseDe } from "./prisma";

export async function entrarCliente(
  clienteId: string,
  usuarioId: string,
  db?: Pick<PrismaClient, "$transaction">,
): Promise<void> {
  exigirUuid(clienteId, "cliente");
  exigirUuid(usuarioId, "usuario");
  await (db ?? (await baseDe("vs010_app"))).$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.usuario_id', ${usuarioId}::text, true)`;
    await tx.$executeRaw`SELECT public.vs010_entrar_cliente(${clienteId}::uuid, ${usuarioId}::uuid)`;
  });
}
