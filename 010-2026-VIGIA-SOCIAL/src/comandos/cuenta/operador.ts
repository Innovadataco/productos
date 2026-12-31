/**
 * Lo común de los comandos de cuenta: quién los corre (`--operador`, declarado y no demostrado) y el candado que ordena
 * los cambios de administradores.
 */
import type { Transaccion } from "@/db/con-cliente";
import { ErrorComando } from "../errores";

/**
 * Hasta el fin de la transacción, nadie más agrega un administrador: ni otro comando de cuenta ni `cliente:alta`. Así
 * lo que se lee de `administrador_idc` sigue valiendo al escribir. Leer la tabla no se frena.
 */
export async function bloquearAdministradores(tx: Transaccion): Promise<void> {
  await tx.$executeRaw`LOCK TABLE public.administrador_idc IN SHARE ROW EXCLUSIVE MODE`;
}

/** El id del operador, que debe ser un administrador activo. La fila queda tomada: su baja espera. */
export async function exigirOperador(tx: Transaccion, correo: string): Promise<string> {
  const [operador] = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT u.id::text AS id FROM usuario AS u JOIN administrador_idc AS a ON a.usuario_id = u.id
    WHERE u.correo = ${correo} AND u.estado = 'activo' FOR SHARE OF u`;
  if (!operador) throw new ErrorComando("El --operador tiene que ser un administrador de IDC activo.");
  return operador.id;
}
