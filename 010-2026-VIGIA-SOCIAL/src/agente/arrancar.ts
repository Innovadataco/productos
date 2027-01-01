/**
 * El montaje del agente: la conexión con X, el vigilante de la clave maestra, los cinco ciclos y el apagado. Todo lo
 * que sale fuera del equipo o mira el reloj se puede inyectar; por omisión, lo de verdad. No comprueba la base ni la
 * desconecta: eso es de quien arranca el proceso.
 */
import { crearAgente, type ProcesoConSenales } from "@/agente/agente";
import { crearCiclo } from "@/agente/ciclo";
import { crearCiclos, type DepsCiclos } from "@/agente/ciclos";
import { crearConexion } from "@/agente/conexion";
import { relojReal, type Reloj } from "@/agente/reloj";
import { crearVigilanteDeClave, type DepsVigilante } from "@/agente/vigilante-de-clave";
import { obtenerLlavero, type Llavero } from "@/cifrado/llavero";
import { clientesActivos, comprobacionesDeClave, conClienteDeAgente, purgarAvisos } from "@/db/con-cliente";
import type { Registro } from "@/registro/log";
import { crearDependenciasX } from "@/conexion-x/dependencias-x";
import type { DependenciasX } from "@/x/transporte";

export interface OpcionesDeArranque {
  readonly registro: Registro;
  readonly proceso: ProcesoConSenales;
  readonly entorno: Readonly<Record<string, string | undefined>>;
  readonly x?: DependenciasX;
  readonly reloj?: Reloj;
  readonly proveedorDe?: DepsCiclos["proveedorDe"];
  readonly clientes?: DepsCiclos["clientes"];
  readonly purgarAvisos?: DepsCiclos["purgarAvisos"];
  readonly enCliente?: DepsCiclos["enCliente"];
  readonly comprobaciones?: DepsVigilante["leer"];
}

const CADA_MINUTO_MS = 60_000;

/**
 * Sin clave maestra solo se apagan leer, clasificar y las conexiones, que la vuelven a pedir y dicen qué falta: aquí no
 * puede tumbar el agente. Con el llavero vacío nunca se llega a abrir nada, y el vigilante lo anuncia.
 */
function llaveroSiHay(entorno: OpcionesDeArranque["entorno"]): Llavero {
  try {
    return obtenerLlavero(entorno);
  } catch {
    return { activa: "", claves: new Map() };
  }
}

/** Se resuelve con el código de salida, tras la señal y sin ningún permiso a medias (salvo que venza su plazo). */
export function correrAgente(o: OpcionesDeArranque): Promise<number> {
  const { registro, proceso, entorno, proveedorDe } = o;
  const enCliente: DepsCiclos["enCliente"] = o.enCliente ?? ((cliente) => (fn) => conClienteDeAgente(cliente, fn));
  const reloj = o.reloj ?? relojReal;
  const vigilante = crearVigilanteDeClave({
    llavero: llaveroSiHay(entorno), leer: o.comprobaciones ?? (() => comprobacionesDeClave()), reloj, registro,
  });
  const { llavero, mirar } = vigilante;
  const conexion = crearConexion({ enCliente, registro, entorno, llavero, x: o.x ?? crearDependenciasX() });
  const ciclos = [
    crearCiclo({ nombre: "clave", cadaMs: CADA_MINUTO_MS, tarea: mirar, reloj, registro }),
    ...crearCiclos({
      clientes: o.clientes ?? (() => clientesActivos()),
      purgarAvisos: o.purgarAvisos ?? (() => purgarAvisos()),
      enCliente, reloj, registro, entorno, conexion, proveedorDe, llavero,
    }),
  ];
  // La primera mirada va antes: ningún ciclo arranca sin saber qué clave puede usar.
  return crearAgente({ registro, proceso, ciclos, antes: mirar, alApagar: conexion.reposo }).iniciar();
}
