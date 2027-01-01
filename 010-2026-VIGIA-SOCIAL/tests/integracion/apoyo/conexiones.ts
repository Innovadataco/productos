/** Una conexión por rol real, con las URL que arma scripts/integracion.mjs. Si falta una, falla: nunca se salta. */
import { PrismaClient } from "@prisma/client";
import { LIMITES_DE_CONEXION } from "@/db/prisma";

export type Rol = "ARRANQUE" | "MIGRADOR" | "APP" | "AGENTE" | "INGRESO";

export function urlDe(rol: Rol): string {
  const url = process.env[`VIGIA_URL_${rol}`];
  if (!url) throw new Error(`Falta VIGIA_URL_${rol}: las pruebas de integración se corren con «npm run test:integracion».`);
  return url;
}

/** Lo que `src/db/prisma.ts` pone en la URL de cada proceso: las pruebas usan el modo de producción. */
const DE_PRODUCCION: Partial<Record<Rol, Readonly<Record<string, string>>>> = {
  APP: LIMITES_DE_CONEXION.vs010_app,
  AGENTE: LIMITES_DE_CONEXION.vs010_agente,
  INGRESO: LIMITES_DE_CONEXION.vs010_ingreso,
};

/** Quien necesite otra cosa (p. ej., sentencias que se conserven) arma su cliente con `urlDe`. */
export function conectar(rol: Rol, conexiones = 2): PrismaClient {
  const url = new URL(urlDe(rol));
  for (const [nombre, valor] of Object.entries(DE_PRODUCCION[rol] ?? {})) url.searchParams.set(nombre, valor);
  url.searchParams.set("connection_limit", String(conexiones));
  return new PrismaClient({ datasourceUrl: url.toString() });
}
