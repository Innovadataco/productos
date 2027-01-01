/**
 * La conexión con X del agente: con qué se pide y se renueva el permiso de cada cliente, qué cuenta tiene y la ronda
 * que identifica y retira. Cada petición arma sus piezas y las suelta: la baja destruye la llave del cliente y no puede
 * quedar una copia abierta.
 */
import { randomUUID } from "node:crypto";
import { crearAtencion } from "@/agente/atender-conexion";
import type { LlaveroVigente } from "@/agente/vigilante-de-clave";
import type { PiezasDeConexion } from "@/agente/ciclos";
import type { LlaveGuardada } from "@/cifrado/llave-vigente";
import { crearAlmacenAgenteBase } from "@/conexion-x/almacen-agente-base";
import { abrirCifradorDePermiso } from "@/conexion-x/cifrar-permiso";
import { cuentaConectada } from "@/conexion-x/cuenta-conectada";
import { crearPiezaPermiso, type PiezaPermisoX } from "@/conexion-x/pieza-permiso";
import { AJUSTES_CONEXION } from "@/conexion-x/tipos";
import type { EnTransaccion } from "@/gasto/transaccion";
import type { PiezaPermiso } from "@/lectura/permiso";
import type { Registro } from "@/registro/log";
import { leerAppX } from "@/x/app";
import type { AjustesX } from "@/x/parametros";
import type { DependenciasX } from "@/x/transporte";

export interface DepsConexion {
  enCliente(cliente: string): EnTransaccion;
  readonly registro: Registro;
  readonly entorno: Readonly<Record<string, string | undefined>>;
  /** Solo las versiones comprobadas; se pide en cada uso. */
  llavero(): LlaveroVigente;
  readonly x: DependenciasX;
  readonly ajustesX?: Partial<AjustesX>;
}

export type ConexionDeAgente = PiezasDeConexion & {
  /**
   * Se resuelve cuando ningún permiso está a medias: salir antes pierde el que X ya entregó o deja un retiro sin
   * anotar. Nunca rechaza.
   */
  reposo(): Promise<void>;
};

export function crearConexion({ enCliente, registro, entorno, llavero, x, ajustesX }: DepsConexion): ConexionDeAgente {
  const app = leerAppX(entorno);
  if (!app) {
    registro.warn(
      "faltan las llaves de la app de X: no se renuevan ni se retiran permisos, ni se pregunta qué cuenta entró",
    );
  }
  // Sin llaves no hay renovación que adelantar: intentarlo en cada lectura solo llenaría el registro.
  const ajustes = app ? AJUSTES_CONEXION : Object.freeze({ ...AJUSTES_CONEXION, margenRenovacionMs: 0 });
  const enVuelo = new Set<Promise<void>>();

  /** Un trabajo que falla también deja de estar en vuelo: lo anota quien lo pidió. */
  const apuntar = (trabajo: Promise<unknown>): void => {
    const quitar = (): void => void enVuelo.delete(reposo);
    const reposo: Promise<void> = trabajo.then(quitar, quitar);
    enVuelo.add(reposo);
  };

  const vigilada = (pieza: PiezaPermisoX): PiezaPermiso => {
    // La pieza anota el trabajo al recibir la llamada: su reposo, pedido justo después, ya lo incluye.
    const conApunte = <T>(trabajo: T): T => {
      apuntar(pieza.reposo());
      return trabajo;
    };
    return {
      clienteId: pieza.clienteId,
      obtener: (senal) => conApunte(pieza.obtener(senal)),
      renovar: (rechazada, senal) => conApunte(pieza.renovar(rechazada, senal)),
    };
  };

  const permisoDe = (clienteId: string, llave: LlaveGuardada): PiezaPermiso =>
    vigilada(
      crearPiezaPermiso({
        cifrador: abrirCifradorDePermiso({ clienteId, ...llave, llavero: llavero() }),
        almacen: crearAlmacenAgenteBase({ clienteId, ahora: x.ahora, ajustes, enTransaccion: enCliente(clienteId) }),
        app,
        ajustes,
        x,
        ajustesX,
        nuevoId: randomUUID,
        registro,
      }),
    );

  const ronda = crearAtencion({ enCliente, registro, entorno, llavero, x, ajustesX, app, ajustes });
  const atender = (cliente: string, senal: AbortSignal): Promise<void> => {
    const trabajo = ronda(cliente, senal);
    apuntar(trabajo);
    return trabajo;
  };

  return Object.freeze({
    permisoDe,
    atender,
    cuentaConectada,
    x,
    reposo: async () => {
      while (enVuelo.size > 0) await Promise.all(enVuelo);
    },
  });
}
