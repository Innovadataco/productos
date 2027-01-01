/**
 * Los siete ciclos del agente y con qué corre cada uno. Borrar corre siempre; avisar solo necesita la base. Al que le
 * falte configuración, o la tenga mal puesta, no se le arranca y se dice cuál es.
 */
import type { LlaveroVigente } from "@/agente/vigilante-de-clave";
import { leerLlaveDeNumero } from "@/agente/aviso-destino/numero";
import { type Canal, canalDesde } from "@/agente/aviso-envio/canal";
import { crearTareaConfirmar } from "@/agente/aviso-envio/confirmar";
import { crearTareaEnviar } from "@/agente/aviso-envio/enviar";
import { leerTopes } from "@/agente/aviso-envio/topes";
import { crearTareaAvisar } from "@/agente/avisar";
import { crearTareaBorrar } from "@/agente/borrar";
import { crearCiclo, type Ciclo } from "@/agente/ciclo";
import { crearTareaClasificar } from "@/agente/clasificar";
import { crearTareaConexiones } from "@/agente/conexiones";
import { cadenciaDe, crearLectorDeCliente, encolarLeidas } from "@/agente/lector-de-cliente";
import type { LlaveGuardada } from "@/cifrado/llave-vigente";
import { crearTareaLeer } from "@/agente/leer";
import { crearPreparador, leerSelloCon, leerSobre, type LeerCuenta } from "@/agente/preparar-cliente";
import type { Reloj } from "@/agente/reloj";
import { crearColaBase } from "@/analisis/cola-base";
import { crearSonda } from "@/analisis/sonda";
import { ErrorCifrado } from "@/cifrado/errores";
import { obtenerLlavero, type Llavero } from "@/cifrado/llavero";
import { crearClasificador } from "@/clasificador/clasificador";
import { crearTemas } from "@/clasificador/temas";
import { ErrorMostrable, motivoMostrable } from "@/errores";
import type { EnTransaccion } from "@/gasto/transaccion";
import { configDesde, type ConfigIa } from "@/ia/config";
import { crearContadorEnMemoria } from "@/ia/contador";
import type { Proveedor } from "@/ia/contrato";
import { crearProveedorLocal } from "@/ia/local";
import type { PiezaPermiso } from "@/lectura/permiso";
import type { Registro } from "@/registro/log";
import type { DependenciasX } from "@/x/transporte";

/** Lo que pone la conexión con X. */
export interface PiezasDeConexion {
  /** Con la llave que el lector ya leyó. */
  permisoDe(cliente: string, llave: LlaveGuardada): PiezaPermiso;
  readonly cuentaConectada: LeerCuenta;
  readonly x: DependenciasX;
  /** Una ronda de la conexión de un cliente: identifica lo recién conectado y retira lo pendiente. */
  atender(cliente: string, senal: AbortSignal): Promise<void>;
}

export interface DepsCiclos {
  /** Los activos. */
  clientes(): Promise<readonly string[]>;
  /** Lo vencido de avisos, de todos los clientes: la llama «borrar». */
  purgarAvisos(): Promise<number>;
  enCliente(cliente: string): EnTransaccion;
  readonly reloj: Reloj;
  readonly registro: Registro;
  readonly entorno: Readonly<Record<string, string | undefined>>;
  /** Las versiones comprobadas de la clave maestra, ahora (ver `vigilante-de-clave.ts`). */
  llavero(): LlaveroVigente;
  /** Nula: no hay con qué conectarse a X. */
  readonly conexion: PiezasDeConexion | null;
  /** Por omisión, el modelo local. */
  readonly proveedorDe?: (config: ConfigIa) => Proveedor;
}

const CADA_MINUTO_MS = 60_000;
/** Mirar si a alguien le toca cuesta una consulta por cliente. */
const CADA_VISTAZO_MS = 5_000;

type Tarea = ((senal: AbortSignal) => Promise<void>) & { readonly reposo?: () => Promise<void> };

function exigirConexion({ conexion }: DepsCiclos): PiezasDeConexion {
  if (!conexion) throw new ErrorMostrable("Falta la conexión con X.");
  return conexion;
}

/** Aunque el código tenga una omisión: decidir qué equipo lee los textos es de quien despliega. */
function exigirVariable({ entorno }: DepsCiclos, nombre: string): void {
  if (!entorno[nombre]) throw new ErrorMostrable(`Falta ${nombre}.`);
}

function tareaLeer(d: DepsCiclos): Tarea {
  const { permisoDe, x } = exigirConexion(d);
  exigirVariable(d, "VIGIA_CICLO_X_DIA");
  const { enCliente, reloj, registro, entorno } = d;
  // Solo para no arrancar sin ella, y decirlo; lo que se usa es lo comprobado.
  obtenerLlavero(entorno);
  const lector = { enCliente, reloj, registro, entorno, x, permisoDe, llavero: d.llavero };
  return crearTareaLeer({
    clientes: d.clientes,
    cadencia: cadenciaDe(lector),
    leer: crearLectorDeCliente(lector),
    trasLeer: encolarLeidas(lector),
    reloj,
    registro,
  });
}

function tareaClasificar(d: DepsCiclos): Tarea {
  const { cuentaConectada } = exigirConexion(d);
  exigirVariable(d, "VIGIA_IA_URL");
  const { clientes, enCliente, reloj, registro, entorno } = d;
  const config = configDesde(entorno);
  const proveedor = (d.proveedorDe ?? crearProveedorLocal)(config);
  obtenerLlavero(entorno);
  const { llavero } = d;
  // La sonda no es de ningún cliente: sin nombres y con el único tema que siempre hay.
  const deLaSonda = {
    proveedor, contador: crearContadorEnMemoria({ gasto: 0 }), temas: crearTemas([]), persona: { alias: [], cuentas: [] },
  };
  return crearTareaClasificar({
    cola: crearColaBase({ clientes, enCliente, leerSobre, leerSello: leerSelloCon(cuentaConectada) }),
    preparar: crearPreparador({ enCliente, cuentaConectada, llavero, proveedor, registro, entorno }),
    sonda: crearSonda(crearClasificador(deLaSonda)),
    reloj,
    registro,
    plazoModeloMs: config.plazoMs,
    hayClave: () => llavero().claves.size > 0,
  });
}

/** Sin el día del ciclo de cobro retira igual; sin las llaves de la app corre, pero los retiros esperan. */
function tareaConexiones(d: DepsCiclos): Tarea {
  const { atender } = exigirConexion(d);
  // Solo para no arrancar sin ella, y decirlo.
  obtenerLlavero(d.entorno);
  return crearTareaConexiones({ clientes: d.clientes, atender, registro: d.registro, reloj: d.reloj });
}

/** Que se sepa: con el simulado las filas dicen «enviado» y no le llega nada a nadie. */
function avisarSiSimulado({ registro }: DepsCiclos, canal: Canal, ciclo: string): void {
  if (canal.nombre === "simulado") registro.warn("canal simulado: no se avisa a nadie", { ciclo });
}

/** Sin canal no se envía nada ni se emite ningún código. */
function tareaEnviar(d: DepsCiclos): Tarea {
  const { clientes, enCliente, reloj, registro, entorno, llavero } = d;
  const canal = canalDesde(entorno);
  const topes = leerTopes(entorno);
  obtenerLlavero(entorno);
  avisarSiSimulado(d, canal, "enviar");
  return crearTareaEnviar({ clientes, enCliente, reloj, registro, entorno, llavero, canal, topes });
}

/** El único que pide la llave de los números: sin ella las alertas salen igual. */
function tareaConfirmar(d: DepsCiclos): Tarea {
  const { clientes, enCliente, reloj, registro, entorno, llavero } = d;
  const canal = canalDesde(entorno);
  const llaveDeNumero = leerLlaveDeNumero(entorno);
  obtenerLlavero(entorno);
  avisarSiSimulado(d, canal, "confirmar");
  return crearTareaConfirmar({ clientes, enCliente, reloj, registro, llavero, canal, llaveDeNumero });
}

/** Los mensajes de `ErrorCifrado` son propios y nombran la variable, nunca la clave. */
const motivoDe = (error: unknown): string => (error instanceof ErrorCifrado ? error.message : motivoMostrable(error));

export function crearCiclos(d: DepsCiclos): readonly Ciclo[] {
  const { reloj, registro } = d;
  const ciclo = (nombre: string, cadaMs: number, armar: (d: DepsCiclos) => Tarea): Ciclo[] => {
    try {
      const tarea = armar(d);
      return [crearCiclo({ nombre, cadaMs, tarea, reposo: tarea.reposo, reloj, registro })];
    } catch (error) {
      registro.warn("ciclo apagado", { ciclo: nombre, motivo: motivoDe(error) });
      return [];
    }
  };
  return [
    ...ciclo("borrar", CADA_MINUTO_MS, crearTareaBorrar),
    ...ciclo("leer", CADA_VISTAZO_MS, tareaLeer),
    ...ciclo("clasificar", CADA_VISTAZO_MS, tareaClasificar),
    ...ciclo("conexiones", CADA_VISTAZO_MS, tareaConexiones),
    ...ciclo("avisar", CADA_MINUTO_MS, crearTareaAvisar),
    ...ciclo("enviar", CADA_VISTAZO_MS, tareaEnviar),
    ...ciclo("confirmar", CADA_VISTAZO_MS, tareaConfirmar),
  ];
}
