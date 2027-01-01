/** El número anterior, para un último mensaje. No es destino: no sirve para alertas. */
import type { LlaveroVigente } from "@/agente/vigilante-de-clave";
import type { Transaccion } from "@/db/con-cliente";
import { abrirDe, abrirLlavesDeAvisos, registrarAviso, type Registrar, type SobreDeUsuario } from "./abrir";

export interface Despedida {
  readonly id: string;
  readonly usuarioId: string;
  readonly numero: string;
}

export async function despedidasDe(
  tx: Transaccion,
  clienteId: string,
  llavero: LlaveroVigente,
  { registrar = registrarAviso }: { readonly registrar?: Registrar } = {},
): Promise<readonly Despedida[]> {
  const filas = await tx.$queryRaw<Array<SobreDeUsuario & { id: string }>>`
    SELECT id::text AS id, usuario::text AS usuario, sobre, llave_version AS version
    FROM public.vs010_aviso_despedidas()`;
  if (filas.length === 0) return [];
  const llaves = await abrirLlavesDeAvisos(tx, clienteId, llavero);
  return filas.flatMap((fila) => {
    const numero = abrirDe(fila, clienteId, llaves, registrar);
    return numero === null ? [] : [{ id: fila.id, usuarioId: fila.usuario, numero }];
  });
}

/** Enviado: el número se borra en todos los clientes. */
export async function cerrarDespedida(tx: Transaccion, id: string): Promise<void> {
  await tx.$executeRaw`SELECT public.vs010_aviso_despedida_cerrar(${id}::uuid)`;
}
