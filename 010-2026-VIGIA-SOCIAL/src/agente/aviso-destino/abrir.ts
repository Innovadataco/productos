/** Abrir los sobres que entrega la base. El que no abre se omite y se registra solo con ids. */
import { abrirNumero } from "@/avisos/numero";
import { crearRegistro } from "@/registro/log";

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
