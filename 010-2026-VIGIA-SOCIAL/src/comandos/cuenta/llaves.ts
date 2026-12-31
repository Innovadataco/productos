/** `cuenta:llaves`: las llaves de una cuenta, esté activa o de baja. Solo lee: no cambia ni audita nada. */
import type { Transaccion } from "@/db/con-cliente";
import { normalizarCorreo } from "@/validacion/correo";
import { ErrorComando } from "../errores";
import { enTurnoDeCuentas, SIN_CUENTA } from "./operador";

export type DatosDeLlaves = Readonly<{ correo: string; operador: string }>;

/** Lo único que se muestra de una llave. El `id` sirve para revocarla, no para entrar. */
export type LlaveDeCuenta = Readonly<{
  id: string;
  equipo: string;
  creada: Date;
  ultimoUso: Date | null;
  sincronizable: boolean;
  revocada: Date | null;
}>;

export async function llavesEnTransaccion(tx: Transaccion, datos: DatosDeLlaves): Promise<readonly LlaveDeCuenta[]> {
  const correo = normalizarCorreo(datos.correo);
  const operador = normalizarCorreo(datos.operador);
  return enTurnoDeCuentas(tx, operador, async () => {
    const [usuario] = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT u.id::text AS id FROM usuario AS u WHERE u.correo = ${correo}`;
    if (!usuario) throw new ErrorComando(SIN_CUENTA);
    return tx.$queryRaw<LlaveDeCuenta[]>`
      SELECT l.id::text AS id, l.equipo, l.creada_en AS creada, l.ultimo_uso AS "ultimoUso", l.sincronizable,
             l.revocada_en AS revocada
      FROM llave_acceso AS l WHERE l.usuario_id = ${usuario.id}::uuid ORDER BY l.creada_en, l.id`;
  });
}
