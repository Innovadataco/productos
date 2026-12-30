/**
 * Fija `app.usuario_id` solo para la transacción, si nadie lo fijó ya: un usuario activo no se pisa, así que escribir a
 * nombre de otro lo rechaza la política. Lo dice la app: el mismo límite que `app.cliente_id`.
 */
import type { Transaccion } from "./con-cliente";

export async function fijarUsuarioSiFalta(tx: Transaccion, usuarioId: string): Promise<void> {
  await tx.$executeRaw`SELECT set_config('app.usuario_id',
    COALESCE(NULLIF(pg_catalog.current_setting('app.usuario_id', true), ''), ${usuarioId}::text), true)`;
}
