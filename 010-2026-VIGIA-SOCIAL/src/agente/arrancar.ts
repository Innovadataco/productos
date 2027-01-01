/**
 * El montaje del agente: la conexión con X, los cuatro ciclos y el apagado. Todo lo que sale fuera del equipo o mira el
 * reloj se puede inyectar; por omisión, lo de verdad. No comprueba la base ni la desconecta: eso es de quien arranca el
 * proceso.
 */
import { crearAgente, type ProcesoConSenales } from "@/agente/agente";
import { crearCiclos, type DepsCiclos } from "@/agente/ciclos";
import { crearConexion } from "@/agente/conexion";
import { relojReal, type Reloj } from "@/agente/reloj";
import { obtenerLlavero, type Llavero } from "@/cifrado/llavero";
import { clientesActivos, conClienteDeAgente } from "@/db/con-cliente";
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
  readonly enCliente?: DepsCiclos["enCliente"];
}

/**
 * Sin clave maestra solo se apagan leer, clasificar y las conexiones, que la vuelven a pedir y dicen qué falta: aquí no
 * puede tumbar el agente. Con el llavero vacío nunca se llega a abrir nada.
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
  const conexion = crearConexion({
    enCliente, registro, entorno, llavero: llaveroSiHay(entorno), x: o.x ?? crearDependenciasX(),
  });
  const ciclos = crearCiclos({
    clientes: o.clientes ?? (() => clientesActivos()),
    enCliente,
    reloj: o.reloj ?? relojReal,
    registro,
    entorno,
    conexion,
    proveedorDe,
  });
  return crearAgente({ registro, proceso, ciclos, alApagar: conexion.reposo }).iniciar();
}
