/**
 * Deja la base de pruebas sin datos. Las tablas de solo inserción rechazan el DELETE incluso al dueño, así que el
 * superusuario de arranque apaga los disparadores SOLO dentro de esta transacción.
 */
import type { PrismaClient } from "@prisma/client";

/** En orden de borrado: primero las que apuntan a otras. */
const TABLAS = [
  "aviso_mensaje", "aviso_envio", "aviso_encendido", "aviso_cola", "aviso_pico",
  "aviso_intento", "aviso_solicitud", "aviso_destino", "aviso_despedida", "aviso_aceptacion", "aviso_tope",
  "x_autorizacion", "x_intento", "x_cuenta",
  "analisis_mencion", "analisis_total_dia", "persona_vigilada",
  "publicacion_cifras", "publicacion_tercero", "publicacion", "publicacion_huella", "cuenta_seguidores",
  "lectura_fuente", "lectura_cliente",
  "gasto_reserva",
  "gasto_ciclo",
  "x_estado",
  "auditoria_cuenta", "intento_acceso", "reto_gastado", "enlace_acceso", "sesion", "llave_acceso", "llave_cliente", "clave_maestra_comprobacion", "parametro", "auditoria", "usuario_cliente", "administrador_idc", "usuario", "cliente",
];

/** No se vacían: el historial de Prisma y la fila del candado de avisos, sin la cual nada se emite ni se evalúa. */
const CONSERVADAS = ["_prisma_migrations", "aviso_candado"];

/** Tablas de public que la limpieza no conoce. */
export async function tablasSinCubrir(db: PrismaClient): Promise<string[]> {
  const filas = await db.$queryRaw<Array<{ tabla: string }>>`
    SELECT c.relname::text AS tabla FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') ORDER BY 1`;
  return filas.map((f) => f.tabla).filter((tabla) => !TABLAS.includes(tabla) && !CONSERVADAS.includes(tabla));
}

export async function vaciarBase(arranque: PrismaClient): Promise<void> {
  const sinCubrir = await tablasSinCubrir(arranque);
  if (sinCubrir.length > 0) throw new Error(`La limpieza no cubre: ${sinCubrir.join(", ")}.`);
  await arranque.$transaction([
    arranque.$executeRawUnsafe("SET LOCAL session_replication_role = replica"),
    ...TABLAS.map((tabla) => arranque.$executeRawUnsafe(`DELETE FROM ${tabla}`)),
  ]);
}
