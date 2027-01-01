/** El número anterior, para un último mensaje. No es destino: no sirve para alertas. */
import type { LlaveroVigente } from "@/agente/vigilante-de-clave";
import type { Transaccion } from "@/db/con-cliente";
import { abrirDe, abrirLlavesDeAvisos, ErrorAvisosSinLlave, registrarAviso, type Registrar, type SobreDeUsuario } from "./abrir";

export interface Despedida {
  readonly id: string;
  readonly usuarioId: string;
  readonly numero: string;
}

/** Deja de ir primero: en la pasada siguiente sale otra del mismo número, si la hay. */
async function marcarQueNoAbre(tx: Transaccion, id: string): Promise<void> {
  await tx.$executeRaw`SELECT public.vs010_aviso_despedida_no_abre(${id}::uuid)`;
}

export interface Despedidas {
  readonly despedidas: readonly Despedida[];
  /** La llave del cliente no abre: no es que no haya ninguna pendiente. */
  readonly sinLlave: boolean;
}

/**
 * Lo que no abre queda marcado en la misma transacción. Por eso, sin la llave entera no lanza: se llevaría las marcas.
 */
export async function despedidasDe(
  tx: Transaccion,
  clienteId: string,
  llavero: LlaveroVigente,
  { registrar = registrarAviso }: { readonly registrar?: Registrar } = {},
): Promise<Despedidas> {
  const filas = await tx.$queryRaw<Array<SobreDeUsuario & { id: string }>>`
    SELECT id::text AS id, usuario::text AS usuario, sobre, llave_version AS version
    FROM public.vs010_aviso_despedidas()`;
  if (filas.length === 0) return { despedidas: [], sinLlave: false };
  let llaves: ReadonlyMap<number, Buffer>;
  try {
    llaves = await abrirLlavesDeAvisos(tx, clienteId, llavero);
  } catch (error) {
    if (!(error instanceof ErrorAvisosSinLlave)) throw error;
    for (const fila of filas) await marcarQueNoAbre(tx, fila.id);
    registrar("aviso_llave_no_disponible", { cliente: clienteId });
    return { despedidas: [], sinLlave: true };
  }
  const abiertas: Despedida[] = [];
  for (const fila of filas) {
    const numero = abrirDe(fila, clienteId, llaves, registrar);
    if (numero === null) await marcarQueNoAbre(tx, fila.id);
    else abiertas.push({ id: fila.id, usuarioId: fila.usuario, numero });
  }
  return { despedidas: abiertas, sinLlave: false };
}

/** Enviado: el número se borra en todos los clientes. */
export async function cerrarDespedida(tx: Transaccion, id: string): Promise<void> {
  await tx.$executeRaw`SELECT public.vs010_aviso_despedida_cerrar(${id}::uuid)`;
}
