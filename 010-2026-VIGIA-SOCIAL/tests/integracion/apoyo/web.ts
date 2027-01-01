/**
 * Entrar como la web: la base solo le cree a un pase de una sesión en uso, así que las pruebas siembran una, como
 * superusuario. Es el único ayudante para eso; en `src` no hay atajo.
 */
import type { Prisma, PrismaClient } from "@prisma/client";
import { afterAll } from "vitest";
import { conCliente as conClienteDeLaWeb, type Transaccion } from "@/db/con-cliente";
import { paseDeHuella } from "@/sesion/token";
import { conectar } from "./conexiones";
import { huellaAlAzar, sembrarSesion } from "./sesiones";

type Consulta = PrismaClient | Prisma.TransactionClient;

export interface Pase {
  readonly huella: Buffer;
  readonly pase: string;
}

/**
 * Siembra una sesión de esa persona con ese cliente y devuelve su pase. `db` tiene que ser del superusuario. Con una
 * persona que no existe no hay sesión que sembrar y el pase no corresponde a ninguna; con un cliente que no existe, la
 * sesión queda sin cliente.
 */
export async function abrirPase(db: Consulta, usuario: string, cliente: string | null = null): Promise<Pase> {
  const huella = huellaAlAzar();
  const elegido = cliente || null;
  const [hay] = await db.$queryRaw<Array<{ persona: boolean; cliente: boolean }>>`
    SELECT EXISTS (SELECT 1 FROM usuario WHERE id = ${usuario}::uuid) AS persona,
      EXISTS (SELECT 1 FROM cliente WHERE id = ${elegido}::uuid) AS cliente`;
  if (hay!.persona) await sembrarSesion(db, { usuario, huella, cliente: hay!.cliente ? elegido : null });
  return { huella, pase: paseDeHuella(huella) };
}

let superusuario: PrismaClient | undefined;

afterAll(async () => {
  await superusuario?.$disconnect();
  superusuario = undefined;
});

/**
 * Como `conCliente` de `src`, con una sesión sembrada para esta sola llamada: se borra al terminar, para que no quede
 * nada que otra prueba cuente (la baja de una persona cierra y audita sus sesiones abiertas).
 */
export async function conCliente<T>(
  clienteId: string,
  usuarioId: string,
  fn: (tx: Transaccion) => Promise<T>,
  db?: Pick<PrismaClient, "$transaction">,
): Promise<T> {
  const arranque = (superusuario ??= conectar("ARRANQUE"));
  const { huella, pase } = await abrirPase(arranque, usuarioId, clienteId);
  try {
    return await conClienteDeLaWeb(clienteId, usuarioId, pase, fn, db);
  } finally {
    await arranque.$executeRaw`DELETE FROM sesion WHERE huella = ${huella}`;
  }
}
