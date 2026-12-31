/**
 * `cuenta:baja`: pasa una cuenta activa a baja. La base cierra sus sesiones y enlaces y revoca sus llaves; aquí se
 * agrega la línea de auditoría con el operador como actor, en la misma transacción.
 */
import type { Transaccion } from "@/db/con-cliente";
import { normalizarCorreo } from "@/validacion/correo";
import { ErrorComando } from "../errores";
import { enTurnoDeCuentas } from "./operador";

export const AVISO_DE_BAJA = "La baja no tiene vuelta atrás y ese correo no se puede volver a usar.";

const SIN_CUENTA_ACTIVA = "No hay una cuenta activa con ese correo: no se cambió nada.";
const A_SI_MISMO = "No puede darse de baja a sí mismo: pídaselo a otro administrador.";

export type DatosDeBajaDeCuenta = Readonly<{ correo: string; operador: string }>;

export async function bajaDeCuentaEnTransaccion(
  tx: Transaccion,
  datos: DatosDeBajaDeCuenta,
): Promise<{ usuarioId: string }> {
  const correo = normalizarCorreo(datos.correo);
  const operador = normalizarCorreo(datos.operador);

  return enTurnoDeCuentas(tx, operador, async (actor) => {
    // El operador es un administrador activo y no puede ser él: siempre queda al menos uno.
    if (correo === operador) throw new ErrorComando(A_SI_MISMO);
    const [usuario] = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT u.id::text AS id FROM usuario AS u WHERE u.correo = ${correo} AND u.estado = 'activo' FOR NO KEY UPDATE OF u`;
    if (!usuario) throw new ErrorComando(SIN_CUENTA_ACTIVA);
    const cambiadas = await tx.$executeRaw`UPDATE usuario SET estado = 'baja'
      WHERE id = ${usuario.id}::uuid AND estado = 'activo'`;
    if (cambiadas !== 1) throw new ErrorComando(SIN_CUENTA_ACTIVA);
    await tx.$executeRaw`INSERT INTO auditoria_cuenta (usuario_id, actor_id, accion)
      VALUES (${usuario.id}::uuid, ${actor}::uuid, 'USUARIO_BAJA')`;
    return { usuarioId: usuario.id };
  });
}
