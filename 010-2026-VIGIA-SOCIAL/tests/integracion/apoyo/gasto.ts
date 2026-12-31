/** Lo común de las pruebas del gasto de X: dos clientes inventados y lo que solo puede hacer el superusuario. */
import type { PrismaClient } from "@prisma/client";
import { conClienteDeAgente } from "@/db/con-cliente";
import type { EnTransaccion } from "@/gasto/transaccion";
import { vaciarBase } from "./limpieza";

const uuidDe = (digito: string): string => [8, 4, 4, 4, 12].map((largo) => digito.repeat(largo)).join("-");

export const CLIENTE_A = uuidDe("c");
export const CLIENTE_B = uuidDe("d");
/** Miembro de los dos clientes. */
export const USUARIO = uuidDe("f");

export async function sembrarClientes(arranque: PrismaClient): Promise<void> {
  await vaciarBase(arranque);
  for (const sentencia of [
    `INSERT INTO cliente (id, nombre) VALUES ('${CLIENTE_A}', 'Cliente Ficticio A'), ('${CLIENTE_B}', 'Cliente Ficticio B')`,
    `INSERT INTO usuario (id, correo) VALUES ('${USUARIO}', 'persona@ejemplo.example')`,
    `INSERT INTO usuario_cliente (cliente_id, usuario_id, rol)
     VALUES ('${CLIENTE_A}', '${USUARIO}', 'ejecutivo'), ('${CLIENTE_B}', '${USUARIO}', 'ejecutivo')`,
  ]) {
    await arranque.$executeRawUnsafe(sentencia);
  }
}

export const comoAgente = (db: PrismaClient, cliente: string): EnTransaccion => (fn) =>
  conClienteDeAgente(cliente, fn, db);

/** Lo que hoy solo puede hacer el superusuario: registrar el gasto previo en el último ciclo del cliente. */
export async function registrarPrevio(arranque: PrismaClient, cliente: string, microUsd: number): Promise<void> {
  const filas = await arranque.$executeRaw`
    UPDATE gasto_ciclo SET previo_micro = ${microUsd}::bigint
    WHERE cliente_id = ${cliente}::text::uuid
      AND inicio = (SELECT max(inicio) FROM gasto_ciclo WHERE cliente_id = ${cliente}::text::uuid)`;
  if (filas !== 1) throw new Error("No había un ciclo donde registrar el gasto previo.");
}

/** Una versión de un parámetro, escrita por el superusuario. */
export async function ponerParametro(
  arranque: PrismaClient,
  cliente: string,
  clave: string,
  valor: number,
  version = 1,
): Promise<void> {
  await arranque.$executeRaw`
    INSERT INTO parametro (cliente_id, clave, valor, version, autor_id, motivo)
    VALUES (${cliente}::text::uuid, ${clave}, to_jsonb(${valor}::int), ${version}::int, ${USUARIO}::text::uuid, 'prueba')`;
}
