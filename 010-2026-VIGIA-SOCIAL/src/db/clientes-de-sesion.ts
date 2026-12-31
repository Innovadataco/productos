/** Los clientes que puede elegir quien tiene la sesión, con el rol de la app. A la base va la huella del token. */
import type { PrismaClient } from "@prisma/client";
import { huellaDeToken } from "@/sesion/token";
import { esUuid } from "@/validacion/uuid";
import { baseDe } from "./prisma";
import { RespuestaDeSesionInesperada } from "./respuesta";

export type ClienteDeSesion = Readonly<{ id: string; nombre: string }>;

function clienteDe(fila: unknown): ClienteDeSesion {
  const { id, nombre } = (fila ?? {}) as { id?: unknown; nombre?: unknown };
  if (!esUuid(id) || typeof nombre !== "string" || nombre === "") throw new RespuestaDeSesionInesperada();
  return Object.freeze({ id, nombre });
}

/** Vacía si no hay sesión viva o no tiene clientes: cuál de las dos lo dice `validarSesion`. */
export async function clientesDeToken(
  token: string,
  db?: Pick<PrismaClient, "$queryRaw">,
): Promise<readonly ClienteDeSesion[]> {
  const huella = huellaDeToken(token);
  if (!huella) return [];
  const base = db ?? (await baseDe("vs010_app"));
  const filas: unknown =
    await base.$queryRaw`SELECT cliente::text AS id, nombre_cliente AS nombre FROM public.vs010_sesion_clientes(${huella}::bytea) ORDER BY nombre_cliente, cliente`;
  if (!Array.isArray(filas)) throw new RespuestaDeSesionInesperada();
  return Object.freeze(filas.map(clienteDe));
}
