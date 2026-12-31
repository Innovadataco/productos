/** El corte de la baja sobre PostgreSQL. Corre como `vs010_migrador`: nombra al cliente en cada sentencia. */
import type { AlmacenBaja } from "./baja";
import { bloquearConexion, cambiarFila, type DepsBaseX } from "./base-comun";
import { filasVivas, type FilaBase } from "./base-filas";
import type { Transaccion } from "@/db/con-cliente";

export interface DepsAlmacenBaja extends Pick<DepsBaseX, "enTransaccion" | "ahora"> {
  readonly clienteId: string;
}

async function cortarFila(d: DepsAlmacenBaja, tx: Transaccion, f: FilaBase): Promise<void> {
  if (f.estado === "canjeando") {
    await cambiarFila(tx, f, { estado: "cerrada", motivo: "baja", revisar_en_x: true });
  } else if (f.estado === "por_retirar") {
    await cambiarFila(tx, f, { proximo_en: null });
  } else {
    await cambiarFila(tx, f, { estado: "por_retirar", motivo: "baja", retiro_pedido_en: d.ahora() });
  }
}

export function crearAlmacenBajaBase(d: DepsAlmacenBaja): AlmacenBaja {
  return {
    cortar: () =>
      d.enTransaccion(async (tx) => {
        await bloquearConexion(tx, d.clienteId);
        await tx.$executeRaw`DELETE FROM x_intento WHERE cliente_id = ${d.clienteId}::text::uuid`;
        const vivas = await filasVivas(tx, d.clienteId);
        for (const f of vivas) await cortarFila(d, tx, f);
        return vivas.map((f) => f.id);
      }),
    estado: (ids) =>
      d.enTransaccion(async (tx) => {
        const filas = await tx.$queryRaw<Array<{ estado: string; turnoVenceEn: Date | null; revisarEnX: boolean }>>`
          SELECT estado, turno_vence_en AS "turnoVenceEn", revisar_en_x AS "revisarEnX" FROM x_autorizacion
          WHERE cliente_id = ${d.clienteId}::text::uuid AND id = ANY(string_to_array(${ids.join(",")}::text, ',')::uuid[])`;
        const porRetirar = filas.filter((f) => f.estado === "por_retirar");
        return {
          porRetirar: porRetirar.length,
          ocupadas: porRetirar.filter((f) => f.turnoVenceEn !== null && f.turnoVenceEn > d.ahora()).length,
          revisarEnX: filas.some((f) => f.estado === "cerrada" && f.revisarEnX),
        };
      }),
  };
}
