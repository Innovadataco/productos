/**
 * Lo que comparten los comandos `x:*`: todo en la transacción que reciben, como migrador y con los tres bloqueos. El
 * que además retiene la fila del cliente la toma antes que ellos (ver `candados.ts`).
 */
import type { Transaccion } from "@/db/con-cliente";
import { exigirUuid } from "@/validacion/uuid";
import { ponerPlazoDeCandado, traduciendoOcupado } from "../candado";
import { ErrorComando } from "../errores";
import { exigirMigrador } from "../exigir-migrador";
import { tomarCandadosDelCliente, tomarFilaDelCliente } from "./candados";

export const CLIENTE_OCUPADO =
  "Hay otra operación en curso sobre este cliente: no se cambió nada. Repita en unos segundos.";
export const SIN_CLIENTE_ACTIVO = "No hay un cliente activo con ese id.";

export type Salida = Readonly<{ resultado: object; aviso?: string | undefined }>;

export async function estadoDelCliente(tx: Transaccion, clienteId: string): Promise<string | undefined> {
  const [fila] = await tx.$queryRaw<Array<{ estado: string }>>`
    SELECT estado FROM cliente WHERE id = ${clienteId}::text::uuid`;
  return fila?.estado;
}

export async function conElCliente<T>(
  tx: Transaccion, clienteId: string, trabajo: () => Promise<T>, { conLaFila = false } = {},
): Promise<T> {
  exigirUuid(clienteId, "cliente");
  await exigirMigrador(tx);
  await ponerPlazoDeCandado(tx);
  return traduciendoOcupado(async () => {
    if (conLaFila) await tomarFilaDelCliente(tx, clienteId);
    await tomarCandadosDelCliente(tx, clienteId);
    if ((await estadoDelCliente(tx, clienteId)) !== "activo") throw new ErrorComando(SIN_CLIENTE_ACTIVO);
    return trabajo();
  }, CLIENTE_OCUPADO);
}
