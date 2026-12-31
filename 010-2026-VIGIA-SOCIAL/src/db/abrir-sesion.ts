/**
 * Abre una sesión con el rol `vs010_ingreso`, que no puede hacer nada más. Recibe solo el id del usuario: quién puede
 * llamarla lo fija el candado de camino único (hasta el 1b, nadie).
 */
import type { PrismaClient } from "@prisma/client";
import type { DuracionDeSesion } from "@/config/entorno";
import { nuevoTokenConHuella } from "@/sesion/token";
import { exigirUuid } from "@/validacion/uuid";
import { baseDe } from "./prisma";
import { esFecha, RespuestaDeSesionInesperada, unaFila } from "./respuesta";

export interface SesionAbierta {
  readonly token: string;
  readonly venceEn: Date;
}

export async function abrirSesion(
  usuarioId: string,
  { vidaMin, inactividadMin }: DuracionDeSesion,
  db?: Pick<PrismaClient, "$queryRaw">,
): Promise<SesionAbierta> {
  exigirUuid(usuarioId, "usuario");
  const { token, huella } = nuevoTokenConHuella();
  const base = db ?? (await baseDe("vs010_ingreso"));
  const { vence } = unaFila(
    await base.$queryRaw`SELECT public.vs010_sesion_abrir(${usuarioId}::uuid, ${huella}::bytea, ${vidaMin}::integer, ${inactividadMin}::integer) AS vence`,
  );
  if (!esFecha(vence)) throw new RespuestaDeSesionInesperada();
  return Object.freeze({ token, venceEn: vence });
}
