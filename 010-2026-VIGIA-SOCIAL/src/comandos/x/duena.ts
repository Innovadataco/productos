/**
 * Marca la cuenta conectada como la dueña de la app (tarifa propia). Pide el usuario de X escrito a mano: marcar la
 * cuenta que no es cambia lo que se cobra.
 */
import { filaAbierta } from "@/conexion-x/base-filas";
import type { Transaccion } from "@/db/con-cliente";
import { ErrorComando } from "../errores";
import { conElCliente, type Salida } from "./comun";

const SIN_VIGENTE = "El cliente no tiene una conexión vigente con X: no se marcó nada.";
const NO_COINCIDE = "Ese usuario no coincide con el de la cuenta conectada: no se marcó nada.";
const QUEDA = "La marca queda hasta que se cambie de cuenta con x:cambiar-cuenta o se dé de baja al cliente.";

export interface DatosDeDuena {
  readonly clienteId: string;
  readonly usuario: string;
}

/** En X las mayúsculas no distinguen, y se suele escribir con arroba. */
const igualado = (usuario: string): string => usuario.replace(/^@/, "").toLowerCase();

export async function duenaEnTransaccion(tx: Transaccion, { clienteId, usuario }: DatosDeDuena): Promise<Salida> {
  return conElCliente(tx, clienteId, async () => {
    const fila = await filaAbierta(tx, clienteId);
    if (fila?.estado !== "vigente" || !fila.cuentaUsuario) throw new ErrorComando(SIN_VIGENTE);
    if (igualado(usuario) !== fila.cuentaUsuario.toLowerCase()) throw new ErrorComando(NO_COINCIDE);
    if (fila.esDuena) return { resultado: { duena: true, yaEstaba: true }, aviso: QUEDA };

    const marcadas = await tx.$executeRaw`UPDATE x_cuenta SET es_duena = true, duena_marcada_en = now()
      WHERE cliente_id = ${clienteId}::text::uuid AND cuenta_x_id = ${fila.cuentaId}`;
    if (marcadas !== 1) throw new ErrorComando("La cuenta conectada no es la fija del cliente: no se marcó nada.");
    await tx.$executeRaw`INSERT INTO auditoria (cliente_id, accion, detalle)
      VALUES (${clienteId}::text::uuid, 'X_DUENA_MARCADA', ${JSON.stringify({ autorizacion: fila.id })}::jsonb)`;
    return { resultado: { duena: true, yaEstaba: false }, aviso: QUEDA };
  });
}
