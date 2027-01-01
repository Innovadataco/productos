/** La cuenta de X del cliente de la transacción. Sirve al rol de la web y al del agente: no toca el permiso. */
import type { Transaccion } from "@/db/con-cliente";

export interface CuentaDeX {
  readonly xId: string;
  readonly usuario: string;
  /** Consta que es la dueña de la app: paga la tarifa propia. */
  readonly esDuena: boolean;
}

/** Nula si hoy no hay ninguna confirmada; una por confirmar o que se pidió retirar no cuenta. */
export async function cuentaConectada(tx: Transaccion): Promise<CuentaDeX | null> {
  const [fila] = await tx.$queryRaw<CuentaDeX[]>`
    SELECT a.cuenta_x_id AS "xId", a.cuenta_usuario AS usuario,
      EXISTS (SELECT 1 FROM x_cuenta AS c WHERE c.cliente_id = a.cliente_id AND c.cuenta_x_id = a.cuenta_x_id
        AND c.es_duena) AS "esDuena"
    FROM x_autorizacion AS a WHERE a.cliente_id = (SELECT vs010_cliente_actual()) AND a.estado = 'vigente'`;
  return fila ?? null;
}
