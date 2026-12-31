/**
 * `cuenta:purgar`: borra lo vencido por tandas, cada una en su transacción y con su línea de auditoría. El plazo de lo
 * que se borra lo decide la base.
 */
import type { Transaccion } from "@/db/con-cliente";
import { normalizarCorreo } from "@/validacion/correo";
import { ErrorComando } from "../errores";
import { enTurnoDeCuentas } from "./operador";

/** Para que el comando termine aunque siga venciendo algo. */
export const TOPE_DE_TANDAS = 200;

export type DatosDePurga = Readonly<{ operador: string }>;
export type ResultadoDePurga = Readonly<{ borradas: number; quedan: boolean }>;

/** Devuelve solo después de confirmar; si no se confirma, lanza. */
type EnTransaccion = <T>(fn: (tx: Transaccion) => Promise<T>) => Promise<T>;

async function purgarTanda(tx: Transaccion, actorId: string): Promise<number> {
  const [fila] = await tx.$queryRaw<Array<{ borradas: unknown }>>`SELECT public.vs010_cuenta_purgar() AS borradas`;
  const borradas = fila?.borradas;
  if (typeof borradas !== "number" || !Number.isSafeInteger(borradas) || borradas < 0) {
    throw new ErrorComando("La base no devolvió cuántas filas borró.");
  }
  if (borradas > 0) {
    // La purga no es de una persona y `usuario_id` es obligatorio: lleva al operador en los dos.
    await tx.$executeRaw`INSERT INTO auditoria_cuenta (usuario_id, actor_id, accion)
      VALUES (${actorId}::uuid, ${actorId}::uuid, 'PURGA')`;
  }
  return borradas;
}

export async function purgarCuentas(datos: DatosDePurga, transaccion: EnTransaccion): Promise<ResultadoDePurga> {
  const operador = normalizarCorreo(datos.operador);
  let borradas = 0;
  try {
    for (let tanda = 0; tanda < TOPE_DE_TANDAS; tanda += 1) {
      const filas = await transaccion((tx) => enTurnoDeCuentas(tx, operador, (actorId) => purgarTanda(tx, actorId)));
      if (filas === 0) return { borradas, quedan: false };
      borradas += filas;
    }
  } catch (error) {
    // Sin nada confirmado, el error original dice qué pasó.
    if (borradas === 0) throw error;
    throw new ErrorComando(`Se borraron ${borradas} filas y se detuvo. Repita el comando.`);
  }
  return { borradas, quedan: true };
}
