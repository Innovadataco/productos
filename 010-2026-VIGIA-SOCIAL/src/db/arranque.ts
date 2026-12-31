/**
 * Para que la web y el agente comprueben su rol al arrancar sin recibir el cliente de Prisma, que no sale de src/db.
 */
import type { RolDeBase } from "./comprobar-rol";
import { baseDe } from "./prisma";

export async function comprobarBaseAlArrancar(rol: Extract<RolDeBase, "vs010_app" | "vs010_agente">): Promise<void> {
  await baseDe(rol);
}
