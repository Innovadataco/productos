/**
 * La conexión de los comandos de alta y baja: con VIGIA_URL_MIGRADOR (nunca DATABASE_URL, que es de la app o del
 * agente), una transacción y se cierra. La web y el agente no la usan.
 */
import { PrismaClient } from "@prisma/client";
import { ErrorMostrable } from "@/errores";
import type { Transaccion } from "./con-cliente";

type Cliente = Pick<PrismaClient, "$transaction" | "$disconnect">;

/**
 * El plazo de un candado es por cada espera: un comando puede encadenar tres de 2 s y Prisma, por defecto, corta la
 * transacción a los 5 s, con un error que no dice qué pasó.
 */
const PLAZO_DE_TRANSACCION_MS = 15_000;

const crearCliente = (url: string): Cliente => new PrismaClient({ datasourceUrl: url });

export async function conMigrador<T>(
  fn: (tx: Transaccion) => Promise<T>,
  crear: (url: string) => Cliente = crearCliente,
): Promise<T> {
  const url = process.env.VIGIA_URL_MIGRADOR;
  // El mensaje no lleva la URL: trae la clave.
  if (!url) throw new ErrorMostrable("Falta VIGIA_URL_MIGRADOR: los comandos se conectan como vs010_migrador.");
  const db = crear(url);
  try {
    return await db.$transaction(fn, { timeout: PLAZO_DE_TRANSACCION_MS });
  } finally {
    // La transacción ya terminó: un fallo al desconectar no la cambia ni debe tapar su error.
    await db.$disconnect().catch(() => process.stderr.write("Aviso: no se pudo desconectar de la base.\n"));
  }
}
