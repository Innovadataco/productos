/**
 * Qué mirar y qué escribir para saber si la web está dentro de un cliente, con los permisos que de verdad tiene; y los
 * que ya no tiene, para probar que su política sigue siendo una segunda barrera.
 */
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";

type Consulta = Pick<PrismaClient, "$queryRaw">;

/** Una llave inventada por cliente: la fila que la web puede ver de cada uno. */
export const altaDeLlaves = (...clientes: readonly string[]): string =>
  `INSERT INTO llave_cliente (cliente_id, version, sobre, kid_maestra) VALUES
    ${clientes.map((cliente) => `('${cliente}', 1, '{}', 'v1')`).join(", ")}`;

/** Los clientes de los que se ve algo. Requiere `altaDeLlaves`. */
export const clientesVistos = async (db: Consulta): Promise<string[]> =>
  (await db.$queryRaw<Array<{ id: string }>>`SELECT cliente_id::text AS id FROM llave_cliente ORDER BY 1`).map((f) => f.id);

/** Algo que la web sí puede insertar, en el cliente que se diga. */
export const altaDeCuenta = (cliente: string): string =>
  `INSERT INTO x_cuenta (cliente_id, cuenta_x_id) VALUES ('${cliente}', '1000001')`;

/** Lo mismo para insertar por modelo: Prisma agrega a `x_cuenta` una columna que la web no escribe. */
export const intentoDe = (clienteId: string, usuarioId: string) => ({
  id: randomUUID(),
  clienteId,
  usuarioId,
  stateHuella: Buffer.alloc(32, 1),
  sesionHuella: Buffer.alloc(32, 2),
  verificadorSobre: {},
  llaveVersion: 1,
  creadoEn: new Date("2030-01-01T00:00:00Z"),
  venceEn: new Date("2030-01-01T00:05:00Z"),
});

/** Solo dentro de una transacción que se deshace: ni la web ni el agente tienen estos permisos. */
export const CON_AUDITORIA: readonly string[] = [
  "GRANT SELECT ON auditoria TO vs010_app",
  "GRANT INSERT (cliente_id, actor_id, accion, detalle) ON auditoria TO vs010_app, vs010_agente",
];
