/**
 * «Mi plan» · lee las reglas de una versión como las usa el núcleo (`DatosRegla`, el nivel como texto decimal). SOLO LEE:
 * lo comparten la pantalla (que calcula la propuesta) y `guardar.ts`.
 */
import "server-only";
import type { Db } from "../acceso";
import type { DatosRegla } from "../validar";

const SELECCION = { instrumentoId: true, condicion: true, nivel: true, accion: true, cantidad: true, plazoHasta: true, detalle: true } as const;

export async function leerReglasDeVersion(db: Db, planVersionId: string): Promise<DatosRegla[]> {
  const filas = await db.reglaPlan.findMany({ where: { planVersionId }, select: SELECCION, orderBy: { id: "asc" } });
  return filas.map((r) => ({ ...r, nivel: r.nivel === null ? null : r.nivel.toFixed() }));
}
