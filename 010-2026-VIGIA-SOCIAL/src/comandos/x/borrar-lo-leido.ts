/**
 * Borra lo leído y su análisis sin tocar la conexión. Se niega con una cuenta conectada o a medias, que volvería a
 * leerlo; con retiros pendientes corre: es la salida para los datos cuando X no deja terminar la baja.
 */
import { filaAbierta } from "@/conexion-x/base-filas";
import type { Transaccion } from "@/db/con-cliente";
import { ErrorComando } from "../errores";
import { conElCliente, type Salida } from "./comun";
import { borrarTodoLoLeido, comoConfirmar, confirmado, contarLoLeido, QUEDAN, type Confirmable } from "./lo-leido";

const CONECTADA =
  "El cliente tiene una cuenta de X conectada o a medias: no se borró nada. " +
  "Desconéctela antes, o use x:cambiar-cuenta.";
const QUEDAN_TAMBIEN = `${QUEDAN} Queda también la cuenta fija.`;

export async function borrarLoLeidoEnTransaccion(tx: Transaccion, datos: Confirmable): Promise<Salida> {
  const { clienteId } = datos;
  return conElCliente(tx, clienteId, async () => {
    const borrar = confirmado(datos);
    if (await filaAbierta(tx, clienteId)) throw new ErrorComando(CONECTADA);
    const leido = await contarLoLeido(tx, clienteId);
    if (!borrar) {
      const aviso = `${comoConfirmar("borrar-lo-leido", clienteId)}\n${QUEDAN_TAMBIEN}`;
      return { resultado: { borraria: leido }, aviso };
    }
    await borrarTodoLoLeido(tx, clienteId);
    await tx.$executeRaw`INSERT INTO auditoria (cliente_id, accion, detalle)
      VALUES (${clienteId}::text::uuid, 'X_LEIDO_BORRADO', ${JSON.stringify(leido)}::jsonb)`;
    return { resultado: { borrado: leido }, aviso: QUEDAN_TAMBIEN };
  });
}
