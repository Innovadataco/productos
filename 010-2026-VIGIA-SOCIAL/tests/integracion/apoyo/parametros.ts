/** Siembra de parámetros por el superusuario. La web ya no los escribe. Datos inventados. */
import type { PrismaClient } from "@prisma/client";
import type { ClaveParametro } from "@/parametros/catalogo";

/** La versión siguiente de esa clave, con los disparadores puestos: solo entra lo que la base admite. */
export async function ponerVersion(
  db: PrismaClient, cliente: string, clave: ClaveParametro, valor: unknown, autor: string,
): Promise<number> {
  const [fila] = await db.$queryRaw<Array<{ version: number }>>`
    INSERT INTO parametro (cliente_id, clave, valor, version, autor_id, motivo)
    SELECT ${cliente}::text::uuid, ${clave}, ${JSON.stringify(valor)}::text::jsonb, COALESCE(max(version), 0) + 1,
      ${autor}::text::uuid, 'ajuste inventado'
    FROM parametro WHERE cliente_id = ${cliente}::text::uuid AND clave = ${clave}
    RETURNING version`;
  return fila!.version;
}

/** Lo que la base ya no deja guardar: sin disparadores, solo en esta transacción. `cuantas` versiones seguidas. */
export async function ponerDanado(
  db: PrismaClient, cliente: string, clave: ClaveParametro, valor: unknown, autor: string, cuantas = 1,
): Promise<void> {
  await db.$transaction([
    db.$executeRawUnsafe("SET LOCAL session_replication_role = replica"),
    db.$executeRaw`
      INSERT INTO parametro (cliente_id, clave, valor, version, autor_id, motivo)
      SELECT ${cliente}::text::uuid, ${clave}, ${JSON.stringify(valor)}::text::jsonb, previa.version + n,
        ${autor}::text::uuid, 'valor dañado inventado'
      FROM (SELECT COALESCE(max(version), 0) AS version FROM parametro
            WHERE cliente_id = ${cliente}::text::uuid AND clave = ${clave}) AS previa,
        generate_series(1, ${cuantas}::int) AS n`,
  ]);
}

/** Quita las versiones de una clave: la tabla es de solo inserción, así que sin disparadores. */
export async function quitarParametro(db: PrismaClient, cliente: string, clave: ClaveParametro): Promise<void> {
  await db.$transaction([
    db.$executeRawUnsafe("SET LOCAL session_replication_role = replica"),
    db.$executeRaw`DELETE FROM parametro WHERE cliente_id = ${cliente}::text::uuid AND clave = ${clave}`,
  ]);
}
