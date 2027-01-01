/**
 * Con qué abre la cola de retiros los permisos de un cliente, y qué hace si la llave no abre. Una clave maestra con
 * otro valor falla igual que un sobre dañado: no se abandona nada sin que el fallo dure.
 */
import { ErrorSinLlaveVigente, type LlaveGuardada } from "@/agente/lector-de-cliente";
import { ErrorCifrado, ErrorClaveMaestraAusente } from "@/cifrado/errores";
import type { Llavero } from "@/cifrado/llavero";
import { abrirCifradorDePermiso, cifradorQueNoAbre, type CifradorDePermiso } from "@/conexion-x/cifrar-permiso";

/** Lo que tiene que llevar seguido sin abrir antes de dar la llave por perdida. */
export const PLAZO_LLAVE_SIN_ABRIR_MS = 24 * 3_600_000;

const SIN_MAESTRA = "falta la clave maestra: no se toca la conexión con X";
const NO_ABRE =
  "la llave del cliente no abre (dañada, o la clave maestra tiene otro valor): no se toca nada hasta que lleve 24 h " +
  "seguidas sin abrir; desde entonces, a los 7 días sus retiros de X se cierran a revisar en X";
const SIN_LLAVE =
  "el cliente no tiene una llave vigente: sus permisos de X no se pueden retirar y a los 7 días se cierran a " +
  "revisar en X";

export interface DepsCifradorDeCliente {
  readonly llavero: Llavero;
  readonly ahora: () => Date;
  avisar(cliente: string, mensaje: string, error?: unknown): void;
}

/** Nulo: en esta ronda no se toca nada del cliente. */
export type CifradorDeCliente = (clienteId: string, llave: LlaveGuardada | null) => CifradorDePermiso | null;

/** Lo que lleva cada cliente sin abrir vive en memoria: al reiniciar el agente se empieza otra vez. */
export function crearCifradorDeCliente({ llavero, ahora, avisar }: DepsCifradorDeCliente): CifradorDeCliente {
  const sinAbrirDesde = new Map<string, number>();

  const sinMaestra = (clienteId: string, error?: unknown): null => {
    sinAbrirDesde.delete(clienteId);
    avisar(clienteId, SIN_MAESTRA, error);
    return null;
  };

  const noAbre = (clienteId: string, error: unknown): CifradorDePermiso | null => {
    const momento = ahora().getTime();
    const desde = sinAbrirDesde.get(clienteId) ?? momento;
    sinAbrirDesde.set(clienteId, desde);
    avisar(clienteId, NO_ABRE, error);
    return momento - desde < PLAZO_LLAVE_SIN_ABRIR_MS ? null : cifradorQueNoAbre(clienteId);
  };

  return (clienteId, llave) => {
    if (llavero.claves.size === 0) return sinMaestra(clienteId);
    // Sin fila no hay duda de configuración: no se espera.
    if (!llave) {
      sinAbrirDesde.delete(clienteId);
      avisar(clienteId, SIN_LLAVE);
      return cifradorQueNoAbre(clienteId);
    }
    try {
      const cifrador = abrirCifradorDePermiso({ clienteId, ...llave, llavero });
      sinAbrirDesde.delete(clienteId);
      return cifrador;
    } catch (error) {
      if (error instanceof ErrorClaveMaestraAusente) return sinMaestra(clienteId, error);
      if (error instanceof ErrorCifrado) return noAbre(clienteId, error);
      throw error;
    }
  };
}
