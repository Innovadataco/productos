/**
 * Deja la base de pruebas sin datos. Las tablas de solo inserción rechazan el DELETE incluso al dueño, así que el
 * superusuario de arranque apaga los disparadores SOLO dentro de esta transacción.
 */
import type { PrismaClient } from "@prisma/client";

/** En orden de borrado: primero las que apuntan a otras. */
const TABLAS = ["llave_cliente", "parametro", "auditoria", "usuario_cliente", "administrador_idc", "usuario", "cliente"];

export async function vaciarBase(arranque: PrismaClient): Promise<void> {
  await arranque.$transaction([
    arranque.$executeRawUnsafe("SET LOCAL session_replication_role = replica"),
    ...TABLAS.map((tabla) => arranque.$executeRawUnsafe(`DELETE FROM ${tabla}`)),
  ]);
}
