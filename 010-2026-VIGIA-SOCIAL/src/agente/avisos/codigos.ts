/**
 * El código de confirmación: lo genera el agente, la base decide si sale y el agente evalúa lo escrito. Todavía no se le
 * envía a nadie: `emitirCodigos` devuelve lo que habrá que enviar después de confirmar la transacción.
 */
import { randomInt } from "node:crypto";
import { huellaDeCodigo } from "@/avisos/codigo";
import { abrirLlaves, llaveVigente } from "@/avisos/llaves";
import { normalizarNumero, REGLA_COLOMBIA, terminaEn, type ReglaDeNumero } from "@/avisos/numero";
import type { Llavero } from "@/cifrado/llavero";
import type { Transaccion } from "@/db/con-cliente";
import { abrirDe, registrarAviso, type Registrar, type SobreDeUsuario } from "./abrir";
import { huellaDeNumero } from "./numero";

const CODIGOS_POSIBLES = 1_000_000;

export interface DepsDeCodigos {
  readonly clienteId: string;
  readonly llavero: Llavero;
  readonly llaveDeNumero: Buffer;
  readonly regla?: ReglaDeNumero;
  readonly registrar?: Registrar;
}

export interface CodigoPorEnviar {
  readonly solicitudId: string;
  readonly usuarioId: string;
  readonly numero: string;
  readonly codigo: string;
}

/** Nulo si lo guardado no es un número que se admita: la base lo deja como señuelo. */
function admitido(numero: string | null, regla: ReglaDeNumero): string | null {
  try {
    return numero === null ? null : normalizarNumero(numero, regla);
  } catch {
    return null;
  }
}

export async function emitirCodigos(tx: Transaccion, deps: DepsDeCodigos): Promise<readonly CodigoPorEnviar[]> {
  const { clienteId, llavero, llaveDeNumero, regla = REGLA_COLOMBIA, registrar = registrarAviso } = deps;
  const pedidas = await tx.$queryRaw<Array<SobreDeUsuario & { solicitud: string }>>`
    SELECT solicitud::text AS solicitud, usuario::text AS usuario, sobre, llave_version AS version
    FROM public.vs010_aviso_por_atender()`;
  if (pedidas.length === 0) return [];
  const llaves = await abrirLlaves(tx, clienteId, llavero);
  const { llave } = llaveVigente(llaves);
  const porEnviar: CodigoPorEnviar[] = [];
  for (const pedida of pedidas) {
    const { solicitud: solicitudId, usuario: usuarioId } = pedida;
    const numero = admitido(abrirDe(pedida, clienteId, llaves, registrar), regla);
    const codigo = String(randomInt(CODIGOS_POSIBLES)).padStart(6, "0");
    const deCodigo = huellaDeCodigo({ clienteId, usuarioId, solicitudId, codigo }, llave);
    const deNumero = numero === null ? null : huellaDeNumero(numero, llaveDeNumero);
    const [fila] = await tx.$queryRaw<Array<{ sale: boolean }>>`
      SELECT public.vs010_aviso_emitir(${solicitudId}::uuid, ${deNumero}::bytea,
        ${numero === null ? null : terminaEn(numero)}::text, ${deCodigo}::bytea) AS sale`;
    if (fila?.sale && numero !== null) porEnviar.push({ solicitudId, usuarioId, numero, codigo });
  }
  return porEnviar;
}

/** Cuántos intentos del cliente activo se evaluaron. */
export async function evaluarIntentos(tx: Transaccion): Promise<number> {
  const [fila] = await tx.$queryRaw<Array<{ evaluados: number }>>`SELECT public.vs010_aviso_evaluar() AS evaluados`;
  return fila?.evaluados ?? 0;
}
