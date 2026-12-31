/**
 * `cuenta:revocar-llaves`: revoca una llave o todas (sin `llave`) y cierra lo que dependía de ellas. La base hace el
 * cambio y lo audita con el operador como actor.
 */
import type { Transaccion } from "@/db/con-cliente";
import { normalizarCorreo } from "@/validacion/correo";
import { exigirUuid } from "@/validacion/uuid";
import { ErrorComando } from "../errores";
import { enTurnoDeCuentas, SIN_CUENTA } from "./operador";

export type DatosDeRevocacion = Readonly<{ correo: string; operador: string; llave?: string | undefined }>;
export type Revocacion = Readonly<{ llaves: number; enlaces: number; sesiones: number }>;

const LLAVE_AJENA = "Esa llave no corresponde a ese correo: no se cambió nada.";

/** La fila de la persona queda tomada, esté activa o de baja: un registro o una entrada a la vez esperan. */
async function tomarCuenta(tx: Transaccion, correo: string): Promise<string> {
  const [usuario] = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT u.id::text AS id FROM usuario AS u WHERE u.correo = ${correo} FOR NO KEY UPDATE OF u`;
  if (!usuario) throw new ErrorComando(SIN_CUENTA);
  return usuario.id;
}

async function exigirLlavePropia(tx: Transaccion, usuarioId: string, llave: string): Promise<void> {
  const [propia] = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT l.id::text AS id FROM llave_acceso AS l WHERE l.id = ${llave}::uuid AND l.usuario_id = ${usuarioId}::uuid`;
  if (!propia) throw new ErrorComando(LLAVE_AJENA);
}

export async function revocarEnTransaccion(tx: Transaccion, datos: DatosDeRevocacion): Promise<Revocacion> {
  const correo = normalizarCorreo(datos.correo);
  const operador = normalizarCorreo(datos.operador);
  const { llave } = datos;
  // Solo la ausencia significa «todas»: un texto vacío es un id mal escrito.
  if (llave !== undefined) exigirUuid(llave, "llave");

  return enTurnoDeCuentas(tx, operador, async (actor) => {
    const usuarioId = await tomarCuenta(tx, correo);
    if (llave !== undefined) await exigirLlavePropia(tx, usuarioId, llave);
    const [hecho] = await tx.$queryRaw<Revocacion[]>`
      SELECT llaves, enlaces, sesiones
      FROM public.vs010_llaves_revocar(${usuarioId}::uuid, ${llave ?? null}::uuid, ${actor}::uuid)`;
    if (!hecho) throw new ErrorComando("La base no devolvió el resultado de la revocación.");
    return { llaves: hecho.llaves, enlaces: hecho.enlaces, sesiones: hecho.sesiones };
  });
}
