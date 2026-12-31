/**
 * Baja de un cliente: lo marca, destruye TODAS las versiones vivas de su llave (sobre en NULL) y lo audita. Exige las
 * filas esperadas: con seguridad por fila, una política que falte no da error sino 0 filas, y la llave seguiría viva.
 * No espera sin fin por la fila: si otra operación la retiene, falla pronto, sin cambiar nada, y se puede repetir.
 */
import type { Transaccion } from "@/db/con-cliente";
import { exigirUuid } from "@/validacion/uuid";
import { ponerPlazoDeCandado, traduciendoOcupado } from "./candado";
import { ErrorComando } from "./errores";
import { exigirMigrador } from "./exigir-migrador";

const FILA_OCUPADA = "La fila del cliente está ocupada por otra operación: no se cambió nada. Repita la baja.";

const CONEXION_X_SIN_RETIRAR =
  "El cliente tiene una conexión con X sin retirar: no se cambió nada. Retírela y repita la baja.";

async function marcarDeBaja(tx: Transaccion, clienteId: string): Promise<number> {
  await ponerPlazoDeCandado(tx);
  try {
    return await traduciendoOcupado(
      () => tx.$executeRaw`UPDATE cliente SET estado = 'baja', baja_en = now()
        WHERE id = ${clienteId}::uuid AND estado = 'activo'`,
      FILA_OCUPADA,
    );
  } catch (error) {
    // La marca la pone el disparador de la 0049.
    if (!String(error).includes("vs010:x_baja")) throw error;
    throw new ErrorComando(CONEXION_X_SIN_RETIRAR);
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
