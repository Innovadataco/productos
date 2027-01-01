/**
 * Quién crea la comprobación de la clave maestra: el alta, junto con la primera llave, y `clave:comprobar` donde ya hay
 * llaves. «Con llaves» es con llaves vivas de esa versión. Solo se crea si no queda duda de que la clave es la buena.
 */
import { abreComprobacion, sellarComprobacion } from "@/cifrado/comprobacion";
import { ErrorCifrado } from "@/cifrado/errores";
import { abrirLlaveCliente } from "@/cifrado/llave-cliente";
import { esVersion, type Llavero } from "@/cifrado/llavero";
import { esSobre } from "@/cifrado/sobre";
import type { Transaccion } from "@/db/con-cliente";
import { ponerPlazoDeCandado, traduciendoOcupado } from "./candado";
import { ErrorComando } from "./errores";
import { exigirMigrador } from "./exigir-migrador";

export type ResultadoDeClave =
  | "creada"
  | "ya_comprobada"
  | "sin_llaves"
  | "llaves_que_no_abren"
  | "comprobacion_no_abre";

export interface InformeDeClave {
  readonly version: string;
  readonly resultado: ResultadoDeClave;
  readonly llavesQueAbren: number;
  /** Solo ids: nunca sobres ni claves. */
  readonly clientesQueNoAbren?: readonly string[];
}

const NO_ABRE =
  "La clave maestra cargada no abre la comprobación guardada: tiene otro valor. No se escribió nada.";
const FALTA_COMPROBAR =
  "Ya hay llaves de esa versión de la clave maestra y ninguna comprobación: corra antes clave:comprobar. " +
  "No se escribió nada.";

/** Dos a la vez con claves distintas: pasa una y la otra mira lo que dejó. Se toma antes de mirar nada. */
export async function bloquearComprobacion(tx: Transaccion): Promise<void> {
  await tx.$executeRaw`SELECT pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('vs010:clave_maestra', 0))`;
}

async function guardada(tx: Transaccion, version: string): Promise<{ sobre: unknown } | undefined> {
  const [fila] = await tx.$queryRaw<Array<{ sobre: unknown }>>`
    SELECT sobre FROM clave_maestra_comprobacion WHERE version = ${version}`;
  return fila;
}

async function crear(tx: Transaccion, version: string, llavero: Llavero): Promise<void> {
  const sobre = JSON.stringify(sellarComprobacion(version, llavero));
  await tx.$executeRaw`INSERT INTO clave_maestra_comprobacion (version, sobre)
    VALUES (${version}, ${sobre}::text::jsonb)`;
}

interface LlaveViva {
  readonly cliente: string;
  readonly version: number;
  readonly sobre: unknown;
}

/** Con el sobre de otra versión no prueba nada de esta, aunque abra: abrir usa el `kid` del sobre. */
function abre({ cliente, version, sobre }: LlaveViva, kid: string, llavero: Llavero): boolean {
  if (!esSobre(sobre) || sobre.kid !== kid) return false;
  try {
    abrirLlaveCliente(cliente, version, sobre, llavero);
    return true;
  } catch (error) {
    if (error instanceof ErrorCifrado) return false;
    throw error;
  }
}

/** Las llaves vivas de esa versión: cuántas abren y de qué clientes son las que no. */
async function probarVivas(tx: Transaccion, version: string, llavero: Llavero) {
  const vivas = await tx.$queryRaw<LlaveViva[]>`
    SELECT cliente_id::text AS cliente, version, sobre FROM llave_cliente
    WHERE sobre IS NOT NULL AND kid_maestra = ${version} ORDER BY cliente_id, version`;
  const malas = vivas.filter((llave) => !abre(llave, version, llavero));
  return { abren: vivas.length - malas.length, noAbren: [...new Set(malas.map((llave) => llave.cliente))] };
}

/** Al alta le basta saber si hay llaves vivas de esa versión: no las abre. */
async function hayVivas(tx: Transaccion, version: string): Promise<boolean> {
  const filas = await tx.$queryRaw<unknown[]>`
    SELECT 1 AS uno FROM llave_cliente WHERE sobre IS NOT NULL AND kid_maestra = ${version} LIMIT 1`;
  return filas.length > 0;
}

/** Antes de la primera escritura del alta, con el candado ya tomado. */
export async function exigirClaveParaAlta(tx: Transaccion, llavero: Llavero): Promise<void> {
  const version = llavero.activa;
  const fila = await guardada(tx, version);
  if (fila) {
    if (!abreComprobacion(version, fila.sobre, llavero)) throw new ErrorComando(NO_ABRE);
    return;
  }
  if (await hayVivas(tx, version)) throw new ErrorComando(FALTA_COMPROBAR);
  await crear(tx, version, llavero);
}

async function comprobar(tx: Transaccion, version: string, llavero: Llavero): Promise<InformeDeClave> {
  const fila = await guardada(tx, version);
  const { abren, noAbren } = await probarVivas(tx, version, llavero);
  const informe = (resultado: ResultadoDeClave): InformeDeClave => ({
    version, resultado, llavesQueAbren: abren, ...(noAbren.length > 0 ? { clientesQueNoAbren: noAbren } : {}),
  });
  if (fila) return informe(abreComprobacion(version, fila.sobre, llavero) ? "ya_comprobada" : "comprobacion_no_abre");
  if (noAbren.length > 0) return informe("llaves_que_no_abren");
  if (abren === 0) return informe("sin_llaves");
  await crear(tx, version, llavero);
  return informe("creada");
}

/** `clave:comprobar`: sobre la versión activa o la que se pida, si está cargada. */
export async function comprobarClaveEnTransaccion(
  tx: Transaccion,
  { version }: { readonly version?: string },
  llavero: Llavero,
): Promise<InformeDeClave> {
  await exigirMigrador(tx);
  const pedida = version ?? llavero.activa;
  if (!esVersion(pedida) || !llavero.claves.has(pedida)) {
    throw new ErrorComando("Esa versión de la clave maestra no está cargada (se escribe «v» y un número).");
  }
  return traduciendoOcupado(async () => {
    await ponerPlazoDeCandado(tx);
    await bloquearComprobacion(tx);
    return comprobar(tx, pedida, llavero);
  });
}
