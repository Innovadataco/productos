/** Una conexión por rol real, con las URL que arma scripts/integracion.mjs. Si falta una, falla: nunca se salta. */
import { PrismaClient } from "@prisma/client";

export type Rol = "ARRANQUE" | "MIGRADOR" | "APP" | "AGENTE" | "INGRESO";

export function urlDe(rol: Rol): string {
  const url = process.env[`VIGIA_URL_${rol}`];
  if (!url) throw new Error(`Falta VIGIA_URL_${rol}: las pruebas de integración se corren con «npm run test:integracion».`);
  return url;
}

export function conectar(rol: Rol, conexiones = 2): PrismaClient {
  const url = new URL(urlDe(rol));
  url.searchParams.set("connection_limit", String(conexiones));
  return new PrismaClient({ datasourceUrl: url.toString() });
}
