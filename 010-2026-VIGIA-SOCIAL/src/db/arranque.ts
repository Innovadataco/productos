/**
 * Para que la web y el agente comprueben sus roles al arrancar sin recibir el cliente de Prisma, que no sale de src/db.
 * Nombra `vs010_ingreso` (y por eso está en la lista del candado de camino único): solo abre y comprueba la conexión.
 * No importa db/ingreso ni llama ninguna de sus funciones.
 */
import type { RolDeBase } from "./comprobar-rol";
import { baseDe, desconectarTodas } from "./prisma";

export async function comprobarBaseAlArrancar(rol: Extract<RolDeBase, "vs010_app" | "vs010_agente">): Promise<void> {
  await baseDe(rol);
}

/** La conexión de ingreso de la web (VIGIA_URL_INGRESO): sin URL o con la de otro rol, rechaza. */
export async function comprobarIngresoAlArrancar(): Promise<void> {
  await baseDe("vs010_ingreso");
}

export async function desconectarAlSalir(): Promise<void> {
  await desconectarTodas();
}
