/**
 * Cambia un parámetro insertando una versión nueva, con quién y por qué (la tabla es de solo inserción). Se llama
 * dentro de `conCliente`. Dos cambios simultáneos de la misma clave chocan en la clave única y uno falla.
 *
 * El autor es el usuario activo: si la transacción no lo tiene, se fija aquí con `autorId` y queda hasta que termine;
 * si ya tiene otro, la base rechaza el cambio.
 */
import type { Transaccion } from "@/db/con-cliente";
import { fijarUsuarioSiFalta } from "@/db/usuario-activo";
import { exigirUuid } from "@/validacion/uuid";
import { definicionDe, type ClaveParametro } from "./catalogo";

export const MOTIVO_MAXIMO = 500;

export interface Cambio {
  readonly clienteId: string;
  readonly clave: ClaveParametro;
  readonly valor: number | string;
  readonly autorId: string;
  readonly motivo: string;
}

export async function escribirParametro(tx: Transaccion, cambio: Cambio): Promise<{ version: number }> {
  const { clienteId, clave, autorId } = cambio;
  exigirUuid(clienteId, "cliente");
  exigirUuid(autorId, "autor");
  const definicion = definicionDe(clave);
  let valor: number | string;
  try {
    valor = definicion.validar(cambio.valor);
  } catch (error) {
    throw new Error(`El parámetro «${clave}» no es válido: ${(error as Error).message}.`);
  }
  const motivo = cambio.motivo.trim();
  if (motivo.length === 0 || motivo.length > MOTIVO_MAXIMO) {
    throw new Error(`El motivo del cambio es obligatorio, de hasta ${MOTIVO_MAXIMO} caracteres.`);
  }
  await fijarUsuarioSiFalta(tx, autorId);
  const anterior = await tx.parametro.findFirst({
    where: { clienteId, clave },
    orderBy: { version: "desc" },
    select: { version: true },
  });
  const version = (anterior?.version ?? 0) + 1;
  await tx.parametro.create({ data: { clienteId, clave, valor, autorId, motivo, version } });
  return { version };
}
