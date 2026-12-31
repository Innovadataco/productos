/**
 * Baja de un cliente: lo marca, destruye TODAS las versiones vivas de su llave (sobre en NULL) y lo audita. Exige las
 * filas esperadas: con seguridad por fila, una política que falte no da error sino 0 filas, y la llave seguiría viva.
 * No espera sin fin por la fila: si otra operación la retiene, falla pronto, sin cambiar nada, y se puede repetir.
 */
import type { Transaccion } from "@/db/con-cliente";
import { exigirUuid } from "@/validacion/uuid";
import { ErrorComando } from "./errores";
import { exigirMigrador } from "./exigir-migrador";

/** `lock_not_available` de PostgreSQL, como lo entrega Prisma en `meta.code`. */
const CANDADO_OCUPADO = "55P03";

async function marcarDeBaja(tx: Transaccion, clienteId: string): Promise<number> {
  // Vale solo para esta transacción. Menos que su plazo (5 s): así falla por el candado, que dice qué pasó.
  await tx.$queryRaw`SET LOCAL lock_timeout = '2s'`;
  try {
    return await tx.$executeRaw`UPDATE cliente SET estado = 'baja', baja_en = now()
      WHERE id = ${clienteId}::uuid AND estado = 'activo'`;
  } catch (error) {
    if ((error as { meta?: { code?: unknown } } | null)?.meta?.code !== CANDADO_OCUPADO) throw error;
    throw new ErrorComando("La fila del cliente está ocupada por otra operación: no se cambió nada. Repita la baja.");
  }
}

export async function bajaEnTransaccion(tx: Transaccion, clienteId: string): Promise<{ llavesDestruidas: number }> {
  exigirUuid(clienteId, "cliente");
  await exigirMigrador(tx);
  const clientes = await marcarDeBaja(tx, clienteId);
  if (clientes !== 1) throw new ErrorComando("No hay un cliente activo con ese id.");

  const [conteo] = await tx.$queryRaw<Array<{ vivas: number }>>`
    SELECT count(*)::int AS vivas FROM llave_cliente WHERE cliente_id = ${clienteId}::uuid AND destruida_en IS NULL`;
  const vivas = conteo?.vivas ?? 0;
  const destruidas = await tx.$executeRaw`UPDATE llave_cliente SET sobre = NULL, destruida_en = now()
    WHERE cliente_id = ${clienteId}::uuid AND destruida_en IS NULL`;
  // Todo cliente nace con su llave: no ver ninguna es un fallo, no un caso.
  if (vivas < 1 || destruidas !== vivas) {
    throw new ErrorComando(`No se destruyó la llave: se veían ${vivas} vivas y cambiaron ${destruidas}.`);
  }

  const detalle = JSON.stringify({ llaves_destruidas: destruidas });
  await tx.$executeRaw`INSERT INTO auditoria (cliente_id, accion, detalle)
    VALUES (${clienteId}::uuid, 'BAJA_CLIENTE', ${detalle}::jsonb)`;
  return { llavesDestruidas: destruidas };
}
