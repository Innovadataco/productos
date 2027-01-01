/**
 * El código de confirmación: lo genera el agente, la base decide si sale y el agente evalúa lo escrito. `emitirCodigos`
 * entrega cada uno a `alEmitir` apenas queda confirmado y devuelve todos.
 *
 * `emitirCodigos` abre sus transacciones y no recibe ninguna: atender en una, las llaves en otra y cada código en la
 * suya. Juntas, se cruzaban con apagar o con una baja y la base mataba a una de las dos.
 */
import type { LlaveroVigente } from "@/agente/vigilante-de-clave";
import { randomInt } from "node:crypto";
import { huellaDeCodigo } from "@/avisos/codigo";
import { llaveVigente } from "@/avisos/llaves";
import { normalizarNumero, REGLA_COLOMBIA, terminaEn, type ReglaDeNumero } from "@/avisos/numero";
import { conClienteDeAgente, type Transaccion } from "@/db/con-cliente";
import type { EnTransaccion } from "@/gasto/transaccion";
import { datosDeError } from "@/lectura/registro-de-error";
import { abrirDe, abrirLlavesDeAvisos, ErrorAvisosSinLlave, registrarAviso, type Registrar, type SobreDeUsuario } from "./abrir";
import { huellaDeNumero } from "./numero";

const CODIGOS_POSIBLES = 1_000_000;

export interface DepsDeCodigos {
  readonly clienteId: string;
  readonly llavero: LlaveroVigente;
  readonly llaveDeNumero: Buffer;
  readonly regla?: ReglaDeNumero;
  readonly registrar?: Registrar;
  /** Solo las pruebas: otra base que la del agente. */
  readonly db?: Parameters<typeof conClienteDeAgente>[2];
  /** La de los ciclos, ya con el cliente fijado. Sin ella, la del agente. */
  readonly enCliente?: EnTransaccion;
  /** Abortada, no se emite otro: lo pedido queda pedido. */
  readonly senal?: AbortSignal;
  /** Cada código, una vez, ya fuera de su transacción. */
  alEmitir?(codigo: CodigoPorEnviar): Promise<void>;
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

/** Lo pedido. No depende de ninguna llave: va en su transacción y se confirma sola. */
const atender = (tx: Transaccion) => tx.$queryRaw<Pedida[]>`
  SELECT solicitud::text AS solicitud, usuario::text AS usuario, sobre, llave_version AS version
  FROM public.vs010_aviso_por_atender()`;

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

/** De su falla, solo la clase: el mensaje puede traer el número o el código. */
async function entregar(uno: CodigoPorEnviar, { clienteId, alEmitir, registrar = registrarAviso }: DepsDeCodigos) {
  try {
    await alEmitir?.(uno);
  } catch (error) {
    const clase = error instanceof Error ? error.constructor.name : typeof error;
    registrar("aviso_codigo_no_se_envio", { cliente: clienteId, usuario: uno.usuarioId, error: clase });
  }
}

export async function emitirCodigos(deps: DepsDeCodigos): Promise<readonly CodigoPorEnviar[]> {
  const { clienteId, registrar = registrarAviso } = deps;
  const transaccion: EnTransaccion = deps.enCliente ?? ((fn) => conClienteDeAgente(clienteId, fn, deps.db));
  const pedidas = await transaccion(atender);
  if (pedidas.length === 0) return [];
  let llaves: Llaves;
  try {
    llaves = await transaccion((tx) => abrirLlavesDeAvisos(tx, clienteId, deps.llavero));
  } catch (error) {
    if (!(error instanceof ErrorAvisosSinLlave)) throw error;
    // Siguen pedidas: sin intento gastado y sin señuelo.
    registrar("aviso_llave_no_disponible", { cliente: clienteId });
    return [];
  }
  const porEnviar: CodigoPorEnviar[] = [];
  for (const pedida of pedidas) {
    if (deps.senal?.aborted) break;
    let uno: CodigoPorEnviar | null = null;
    try {
      uno = await transaccion((tx) => emitirUno(tx, pedida, llaves, deps));
    } catch (error) {
      // La suya queda pedida. No se pierden los códigos de las que ya se confirmaron. Del error, nunca su mensaje.
      registrar("aviso_no_se_emitio", { cliente: clienteId, usuario: pedida.usuario, ...datosDeError(error) });
    }
    if (!uno) continue;
    porEnviar.push(uno);
    await entregar(uno, deps);
  }
  return porEnviar;
}

/** Cuántos intentos del cliente activo se evaluaron. */
export async function evaluarIntentos(tx: Transaccion): Promise<number> {
  const [fila] = await tx.$queryRaw<Array<{ evaluados: number }>>`SELECT public.vs010_aviso_evaluar() AS evaluados`;
  return fila?.evaluados ?? 0;
}
