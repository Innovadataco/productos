// Precondición «PUBLIC no tiene USAGE sobre el esquema public» para las pruebas que esperan 42501 de un rol sin USAGE (D-038 R1b).
// No se supone: en una PostgreSQL 16 NUEVA (el servicio de CI) PUBLIC SÍ tiene USAGE, y solo crear-roles-prod.sql lo revoca; tras el `prisma migrate reset`
// de la integración local, no. Cada prueba la fija DENTRO de su transacción con ROLLBACK ejecutando la línea LITERAL de crear-roles-prod.sql, leída por su
// contenido (no por número de línea; si no aparece exactamente una vez, falla), y comprueba con la guarda que ya no hay USAGE de PUBLIC.
// No es una prueba (no termina en .test.ts).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { PrismaClient } from "@prisma/client";

type Tx = Pick<PrismaClient, "$executeRawUnsafe" | "$queryRawUnsafe">;

/** `base-nueva`: PUBLIC parte CON USAGE (PostgreSQL recién creada, como en CI). `base-reiniciada`: parte como la deja el reset de la integración local. */
export type EstadoDePublic = "base-nueva" | "base-reiniciada";

const LINEA = /^[ \t]*REVOKE ALL ON SCHEMA public FROM PUBLIC;[ \t]*$/gm;

/** La línea que revoca el USAGE de PUBLIC, tal cual está en `texto` (sin comentarios): exactamente una vez, o falla. */
export function lineaRevokePublic(texto: string): string {
  const encontradas = texto.replace(/--.*$/gm, "").match(LINEA) ?? [];
  if (encontradas.length !== 1) throw new Error(`«REVOKE ALL ON SCHEMA public FROM PUBLIC;» debe aparecer exactamente una vez en crear-roles-prod.sql y aparece ${encontradas.length}`);
  return encontradas[0]!.trim();
}

export const lineaDelArchivo = (): string =>
  lineaRevokePublic(readFileSync(fileURLToPath(new URL("../../../scripts/crear-roles-prod.sql", import.meta.url)), "utf8"));

/** La guarda: falla si PUBLIC todavía tiene USAGE sobre public (la prueba no distinguiría nada). */
export async function guardaSinUsageDePublic(tx: Tx): Promise<void> {
  const r = await tx.$queryRawUnsafe<{ usa: boolean }[]>("SELECT has_schema_privilege('public','public','USAGE') AS usa");
  if (r[0]?.usa !== false) throw new Error("PUBLIC tiene USAGE sobre el esquema public: la precondición de la prueba no se cumple");
}

/** Dentro de la transacción de la prueba (que se deshace): el estado de partida, la línea literal y la guarda. Pide ser el dueño del esquema o superusuario. */
export async function precondicionPublic(tx: Tx, estado: EstadoDePublic): Promise<void> {
  if (estado === "base-nueva") await tx.$executeRawUnsafe("GRANT USAGE ON SCHEMA public TO PUBLIC");
  await tx.$executeRawUnsafe(lineaDelArchivo());
  await guardaSinUsageDePublic(tx);
}
