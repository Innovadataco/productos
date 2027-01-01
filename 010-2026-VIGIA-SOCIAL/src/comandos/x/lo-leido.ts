/** Lo leído de un cliente: cuánto hay, cómo se borra y lo que queda después. */
import type { Transaccion } from "@/db/con-cliente";
import { ErrorComando } from "../errores";

export interface LoLeido {
  readonly publicaciones: number;
  readonly analisis: number;
  readonly totales: number;
  readonly seguidores: number;
  readonly fuentes: number;
}

export const QUEDAN =
  "Quedan las huellas de publicaciones, las pausas, el freno, el gasto, la auditoría, los nombres vigilados y el " +
  "historial de conexiones.";

export interface Confirmable {
  readonly clienteId: string;
  /** El id del cliente, repetido. Sin él no se borra nada. */
  readonly confirmar?: string;
}

/** `false`: solo se mira. Un id distinto no vale como confirmación. */
export function confirmado({ clienteId, confirmar }: Confirmable): boolean {
  if (confirmar === undefined) return false;
  if (confirmar !== clienteId) {
    throw new ErrorComando("El id que confirma no coincide con el del cliente: no se cambió nada.");
  }
  return true;
}

export const comoConfirmar = (orden: string, clienteId: string): string =>
  `No se borró nada. Para hacerlo, repita: x:${orden} --cliente ${clienteId} --confirmar ${clienteId}`;

export async function contarLoLeido(tx: Transaccion, clienteId: string): Promise<LoLeido> {
  const [cuenta] = await tx.$queryRaw<LoLeido[]>`
    SELECT (SELECT count(*)::int FROM publicacion WHERE cliente_id = ${clienteId}::text::uuid) AS publicaciones,
      (SELECT count(*)::int FROM analisis_mencion WHERE cliente_id = ${clienteId}::text::uuid) AS analisis,
      (SELECT count(*)::int FROM analisis_total_dia WHERE cliente_id = ${clienteId}::text::uuid) AS totales,
      (SELECT count(*)::int FROM cuenta_seguidores WHERE cliente_id = ${clienteId}::text::uuid) AS seguidores,
      (SELECT count(*)::int FROM lectura_fuente WHERE cliente_id = ${clienteId}::text::uuid) AS fuentes`;
  return cuenta!;
}

/** La función de la base (0050) borra también el análisis y quita el turno a quien estuviera leyendo. */
export async function borrarTodoLoLeido(tx: Transaccion, clienteId: string): Promise<void> {
  await tx.$executeRaw`SELECT public.vs010_borrar_lo_leido(${clienteId}::text::uuid)`;
}
