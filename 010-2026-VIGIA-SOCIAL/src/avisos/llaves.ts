/** Las llaves vivas del cliente, abiertas, para el número y el código. Se usan y se sueltan: no se guardan. */
import { abrirLlaveCliente } from "@/cifrado/llave-cliente";
import type { Llavero } from "@/cifrado/llavero";
import type { Transaccion } from "@/db/con-cliente";
import { ErrorMostrable } from "@/errores";

export async function abrirLlaves(
  tx: Transaccion,
  clienteId: string,
  llavero: Llavero,
): Promise<ReadonlyMap<number, Buffer>> {
  const filas = await tx.$queryRaw<Array<{ version: number; sobre: unknown }>>`
    SELECT version, sobre FROM llave_cliente WHERE cliente_id = ${clienteId}::uuid AND destruida_en IS NULL`;
  return new Map(filas.map((f) => [f.version, abrirLlaveCliente(clienteId, f.version, f.sobre, llavero)]));
}

/** La más nueva: con ella se cifra y se calcula la huella del código, igual en la web y en el agente. */
export function llaveVigente(llaves: ReadonlyMap<number, Buffer>): Readonly<{ version: number; llave: Buffer }> {
  const version = Math.max(...llaves.keys());
  const llave = llaves.get(version);
  if (!llave) throw new ErrorMostrable("El cliente no tiene una llave viva.");
  return { version, llave };
}
