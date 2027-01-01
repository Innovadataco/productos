/** El corte de la baja sobre PostgreSQL. Corre como `vs010_migrador`: nombra al cliente en cada sentencia. */
import type { AlmacenBaja, EstadoDeBaja } from "./baja";
import { bloquearConexion, cambiarFila, type DepsBaseX } from "./base-comun";
import { filaAbierta, type FilaBase } from "./base-filas";
import type { Transaccion } from "@/db/con-cliente";

export interface DepsAlmacenBaja extends Pick<DepsBaseX, "enTransaccion" | "ahora"> {
  readonly clienteId: string;
}

/** Lo ya pedido solo pierde la espera. De una vez: pueden ser miles. Los ids vuelven juntos, en una sola fila. */
async function apurarPendientes(d: DepsAlmacenBaja, tx: Transaccion): Promise<string[]> {
  const [hecho] = await tx.$queryRaw<Array<{ ids: string | null }>>`
    WITH apuradas AS (
      UPDATE x_autorizacion SET proximo_en = NULL
      WHERE cliente_id = ${d.clienteId}::text::uuid AND estado = 'por_retirar' RETURNING id
    )
    SELECT string_agg(id::text, ',') AS ids FROM apuradas`;
  return hecho?.ids?.split(",") ?? [];
}

async function cortarAbierta(tx: Transaccion, f: FilaBase): Promise<void> {
  if (f.estado === "canjeando") {
    await cambiarFila(tx, f, { estado: "cerrada", motivo: "baja", revisar_en_x: true });
  } else {
    await cambiarFila(tx, f, { estado: "por_retirar", motivo: "baja" });
  }
}

export function crearAlmacenBajaBase(d: DepsAlmacenBaja): AlmacenBaja {
  return {
    cortar: () =>
      d.enTransaccion(async (tx) => {
        await bloquearConexion(tx, d.clienteId);
        await tx.$executeRaw`DELETE FROM x_intento WHERE cliente_id = ${d.clienteId}::text::uuid`;
        const ids = await apurarPendientes(d, tx);
        const abierta = await filaAbierta(tx, d.clienteId);
        if (!abierta) return ids;
        await cortarAbierta(tx, abierta);
        return [...ids, abierta.id];
      }),
    estado: (ids) =>
      d.enTransaccion(async (tx) => {
        const [cuenta] = await tx.$queryRaw<Array<EstadoDeBaja>>`
          SELECT count(*) FILTER (WHERE estado = 'por_retirar')::int AS "porRetirar",
            count(*) FILTER (WHERE estado = 'por_retirar'
              AND turno_vence_en > ${d.ahora().toISOString()}::text::timestamptz)::int AS ocupadas,
            COALESCE(bool_or(estado = 'cerrada' AND revisar_en_x), false) AS "revisarEnX"
          FROM x_autorizacion
          WHERE cliente_id = ${d.clienteId}::text::uuid AND id = ANY(string_to_array(${ids.join(",")}::text, ',')::uuid[])`;
        return cuenta!;
      }),
  };
}
