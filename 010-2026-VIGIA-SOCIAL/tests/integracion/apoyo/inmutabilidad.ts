/** Una tabla de solo inserción: nadie la cambia ni la vacía, ni su dueño. Corre en una transacción del superusuario. */
import type { Prisma } from "@prisma/client";
import { intentar, pasarARol } from "./transacciones";

/** Lo que frena a cada uno: a la app, al agente y al ingreso, el permiso; al dueño y al superusuario, el disparador. */
const FRENOS = [
  ["vs010_app", /permission denied/],
  ["vs010_agente", /permission denied/],
  ["vs010_ingreso", /permission denied/],
  ["vs010_migrador", /solo inserción/],
  ["superusuario", /solo inserción/],
] as const;

export async function problemasDeInmutabilidad(
  tx: Prisma.TransactionClient,
  tabla: string,
  columna: string,
  cliente: string,
): Promise<string[]> {
  const sentencias = [
    ["UPDATE", `UPDATE ${tabla} SET ${columna} = ${columna}`],
    ["DELETE", `DELETE FROM ${tabla}`],
    ["TRUNCATE", `TRUNCATE ${tabla}`],
  ] as const;
  const problemas: string[] = [];
  for (const [rol, freno] of FRENOS) {
    if (rol === "superusuario") await tx.$executeRawUnsafe("RESET SESSION AUTHORIZATION");
    else await pasarARol(tx, rol, { cliente });
    for (const [verbo, sentencia] of sentencias) {
      const { error } = await intentar(tx, sentencia);
      if (!freno.test(error)) problemas.push(`${rol}: ${verbo} en ${tabla} no lo frena lo esperado`);
    }
  }
  await tx.$executeRawUnsafe("RESET SESSION AUTHORIZATION");
  return problemas;
}
