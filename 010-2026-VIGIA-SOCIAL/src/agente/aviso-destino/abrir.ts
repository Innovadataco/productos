/** Abrir los sobres que entrega la base. El que no abre se omite y se registra solo con ids. */
import type { LlaveroVigente } from "@/agente/vigilante-de-clave";
import { abrirLlaves } from "@/avisos/llaves";
import { abrirNumero } from "@/avisos/numero";
import { ErrorCifrado } from "@/cifrado/errores";
import type { Transaccion } from "@/db/con-cliente";
import { ErrorMostrable } from "@/errores";
import { crearRegistro } from "@/registro/log";

/** No es «no hay nadie»: hoy no se puede saber a quién. Nada se da por perdido. */
export class ErrorAvisosSinLlave extends ErrorMostrable {
  constructor() {
    super("La llave del cliente no se puede abrir (clave maestra sin comprobar, o llave dañada o destruida).");
    this.name = "ErrorAvisosSinLlave";
  }
}

export async function abrirLlavesDeAvisos(
  tx: Transaccion,
  clienteId: string,
  llavero: LlaveroVigente,
): Promise<ReadonlyMap<number, Buffer>> {
  try {
    const llaves = await abrirLlaves(tx, clienteId, llavero);
    if (llaves.size === 0) throw new ErrorAvisosSinLlave();
    return llaves;
  } catch (error) {
    if (error instanceof ErrorCifrado) throw new ErrorAvisosSinLlave();
    throw error;
  }
}

export type Registrar = (evento: string, datos: Readonly<Record<string, string>>) => void;

export const registrarAviso: Registrar = crearRegistro({ nivel: "warn" }).warn;

export interface SobreDeUsuario {
  readonly usuario: string;
  readonly sobre: unknown;
  readonly version: number;
}

export function abrirDe(
  { usuario, sobre, version }: SobreDeUsuario,
  clienteId: string,
  llaves: ReadonlyMap<number, Buffer>,
  registrar: Registrar,
): string | null {
  try {
    const llave = llaves.get(version);
    if (llave) return abrirNumero(sobre, { clienteId, usuarioId: usuario, version }, llave);
  } catch {
    // Abajo se registra: el error de cifrado no dice nada más útil.
  }
  registrar("aviso_sobre_no_abre", { cliente: clienteId, usuario });
  return null;
}
