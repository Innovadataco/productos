/**
 * El código de confirmación: lo genera el agente, la base decide si sale y el agente evalúa lo escrito. Todavía no se le
 * envía a nadie: `emitirCodigos` devuelve lo que ya quedó confirmado y habrá que enviar.
 *
 * `emitirCodigos` abre sus transacciones y no recibe ninguna: atender (que purga) en una y cada código en otra. Juntas,
 * se cruzaban con apagar o con una baja y la base mataba a una de las dos.
 */
import { randomInt } from "node:crypto";
import { huellaDeCodigo } from "@/avisos/codigo";
import { abrirLlaves, llaveVigente } from "@/avisos/llaves";
import { normalizarNumero, REGLA_COLOMBIA, terminaEn, type ReglaDeNumero } from "@/avisos/numero";
import type { Llavero } from "@/cifrado/llavero";
import { conClienteDeAgente, type Transaccion } from "@/db/con-cliente";
import { abrirDe, registrarAviso, type Registrar, type SobreDeUsuario } from "./abrir";
import { huellaDeNumero } from "./numero";

const CODIGOS_POSIBLES = 1_000_000;

export interface DepsDeCodigos {
  readonly clienteId: string;
  readonly llavero: Llavero;
  readonly llaveDeNumero: Buffer;
  readonly regla?: ReglaDeNumero;
  readonly registrar?: Registrar;
  /** Solo las pruebas: otra base que la del agente. */
  readonly db?: Parameters<typeof conClienteDeAgente>[2];
}

export interface CodigoPorEnviar {
  readonly solicitudId: string;
  readonly usuarioId: string;
  readonly numero: string;
  readonly codigo: string;
}

type Pedida = SobreDeUsuario & Readonly<{ solicitud: string }>;
type Llaves = ReadonlyMap<number, Buffer>;

/** Nulo si lo guardado no es un número que se admita: la base lo deja como señuelo. */
function admitido(numero: string | null, { clienteId, regla = REGLA_COLOMBIA, registrar = registrarAviso }: DepsDeCodigos,
  usuario: string): string | null {
  if (numero === null) return null;
  try {
    return normalizarNumero(numero, regla);
  } catch {
    // El error no repite el número; se deja constancia de quién, para que alguien lo mire.
    registrar("aviso_numero_no_admitido", { cliente: clienteId, usuario });
    return null;
  }
}

async function atender(tx: Transaccion, { clienteId, llavero }: DepsDeCodigos) {
  const pedidas = await tx.$queryRaw<Pedida[]>`
    SELECT solicitud::text AS solicitud, usuario::text AS usuario, sobre, llave_version AS version
    FROM public.vs010_aviso_por_atender()`;
  const llaves: Llaves = pedidas.length === 0 ? new Map() : await abrirLlaves(tx, clienteId, llavero);
  return { pedidas, llaves };
}

/** Nulo si no sale: señuelo, «muchos» o una solicitud que otro tiene tomada y queda para la pasada siguiente. */
async function emitirUno(tx: Transaccion, pedida: Pedida, llaves: Llaves, deps: DepsDeCodigos) {
  const { clienteId, llaveDeNumero, registrar = registrarAviso } = deps;
  const { solicitud: solicitudId, usuario: usuarioId } = pedida;
  const numero = admitido(abrirDe(pedida, clienteId, llaves, registrar), deps, usuarioId);
  const codigo = String(randomInt(CODIGOS_POSIBLES)).padStart(6, "0");
  const deCodigo = huellaDeCodigo({ clienteId, usuarioId, solicitudId, codigo }, llaveVigente(llaves).llave);
  const deNumero = numero === null ? null : huellaDeNumero(numero, llaveDeNumero);
  const [fila] = await tx.$queryRaw<Array<{ sale: boolean }>>`
    SELECT public.vs010_aviso_emitir(${solicitudId}::uuid, ${deNumero}::bytea,
      ${numero === null ? null : terminaEn(numero)}::text, ${deCodigo}::bytea) AS sale`;
  return fila?.sale && numero !== null ? { solicitudId, usuarioId, numero, codigo } : null;
}

export async function emitirCodigos(deps: DepsDeCodigos): Promise<readonly CodigoPorEnviar[]> {
  const { clienteId, registrar = registrarAviso } = deps;
  const transaccion = <T>(fn: (tx: Transaccion) => Promise<T>) => conClienteDeAgente(clienteId, fn, deps.db);
  const { pedidas, llaves } = await transaccion((tx) => atender(tx, deps));
  const porEnviar: CodigoPorEnviar[] = [];
  for (const pedida of pedidas) {
    try {
      const uno = await transaccion((tx) => emitirUno(tx, pedida, llaves, deps));
      if (uno) porEnviar.push(uno);
    } catch {
      // La suya queda pedida. No se pierden los códigos de las que ya se confirmaron.
      registrar("aviso_no_se_emitio", { cliente: clienteId, usuario: pedida.usuario });
    }
  }
  return porEnviar;
}

/** Cuántos intentos del cliente activo se evaluaron. */
export async function evaluarIntentos(tx: Transaccion): Promise<number> {
  const [fila] = await tx.$queryRaw<Array<{ evaluados: number }>>`SELECT public.vs010_aviso_evaluar() AS evaluados`;
  return fila?.evaluados ?? 0;
}
