/**
 * Arma lo que `atenderConexiones` necesita para un cliente y corre una ronda. Todo se arma aquí y se suelta al acabar:
 * la baja destruye la llave del cliente y no puede quedar una copia abierta.
 */
import { randomUUID } from "node:crypto";
import { crearLimiteDeAvisos } from "@/agente/avisos";
import { crearCifradorDeCliente } from "@/agente/cifrador-de-cliente";
import { ErrorSinLlaveVigente, leerLlave, type LlaveGuardada } from "@/agente/lector-de-cliente";
import type { Llavero } from "@/cifrado/llavero";
import { crearAlmacenAgenteBase } from "@/conexion-x/almacen-agente-base";
import { atenderConexiones } from "@/conexion-x/atender";
import { claseDe } from "@/conexion-x/comun";
import type { AjustesConexion } from "@/conexion-x/tipos";
import type { Transaccion } from "@/db/con-cliente";
import { leerAjustesDeContador } from "@/gasto/ajustes";
import { crearContador } from "@/gasto/contador";
import type { EnTransaccion } from "@/gasto/transaccion";
import { resolverParametro } from "@/parametros/leer";
import type { Registro } from "@/registro/log";
import type { AjustesX } from "@/x/parametros";
import type { CredencialesX, DependenciasX } from "@/x/transporte";

export interface DepsAtencion {
  enCliente(cliente: string): EnTransaccion;
  readonly registro: Registro;
  readonly entorno: Readonly<Record<string, string | undefined>>;
  readonly llavero: Llavero;
  readonly x: DependenciasX;
  readonly ajustesX?: Partial<AjustesX>;
  readonly app: CredencialesX | null;
  readonly ajustes: AjustesConexion;
}

type Limite = ReturnType<typeof crearLimiteDeAvisos>;

/** Un paso que falla en cada vuelta se anota de hora en hora por cliente, paso y clase: uno distinto no se esconde. */
function registroDeCliente(registro: Registro, toca: Limite, cliente: string): Pick<Registro, "warn" | "error"> {
  return {
    warn: (mensaje, datos) => registro.warn(mensaje, datos),
    error: (mensaje, datos) => {
      if (toca(`${cliente} ${mensaje} ${datos?.paso} ${datos?.error}`)) registro.error(mensaje, { cliente, ...datos });
    },
  };
}

/** Nula: no hay llave vigente. Un fallo de la base se propaga. */
async function llaveSiHay(tx: Transaccion): Promise<LlaveGuardada | null> {
  try {
    return await leerLlave(tx);
  } catch (error) {
    if (error instanceof ErrorSinLlaveVigente) return null;
    throw error;
  }
}

/**
 * Solo sale del entorno, sin base: un valor inválido no deja a medias ninguna transacción. Sin él, retirar sigue.
 */
function diaDeCicloSiVale(entorno: DepsAtencion["entorno"], alFallar: (error: unknown) => void): number | undefined {
  try {
    return resolverParametro("ciclo_x_dia", null, entorno).valor;
  } catch (error) {
    alFallar(error);
    return undefined;
  }
}

export function crearAtencion(d: DepsAtencion): (cliente: string, senal: AbortSignal) => Promise<void> {
  const { x, entorno, registro, llavero, ajustes } = d;
  const toca = crearLimiteDeAvisos(x.ahora);
  const avisar = (cliente: string, mensaje: string, error?: unknown): void => {
    if (!toca(`${cliente} ${mensaje}`)) return;
    registro.warn(mensaje, { cliente, ...(error === undefined ? {} : { error: claseDe(error) }) });
  };
  const cifradorDe = crearCifradorDeCliente({ llavero, ahora: x.ahora, avisar });
  return async (clienteId, senal) => {
    if (senal.aborted) return;
    const enTransaccion = d.enCliente(clienteId);
    const cifrador = cifradorDe(clienteId, await enTransaccion(llaveSiHay));
    if (!cifrador) return;
    await atenderConexiones(
      {
        almacen: crearAlmacenAgenteBase({ clienteId, ahora: x.ahora, ajustes, enTransaccion }),
        cifrador,
        contador: crearContador({
          clienteId, enTransaccion, ahora: x.ahora, leerAjustes: (tx) => leerAjustesDeContador(tx, entorno),
        }),
        diaDeCiclo: diaDeCicloSiVale(entorno, (error) =>
          avisar(clienteId, "VIGIA_CICLO_X_DIA no es válido: se sigue sin día de ciclo", error),
        ),
        app: d.app,
        ajustes,
        x,
        ajustesX: d.ajustesX,
        nuevoId: randomUUID,
        registro: registroDeCliente(registro, toca, clienteId),
      },
      senal,
    );
  };
}
