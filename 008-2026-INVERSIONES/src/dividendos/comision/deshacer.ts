/**
 * `--deshacer --carga <id>` de registrar-comision-dividendos (INV-SPEC-28, F3). La base es de solo inserción: no se borra
 * ningún ajuste. Por cada ajuste EXTRACTO de la categoría COMISION_DIVIDENDO_TRII cuyo motivo cita esa carga y que aún no
 * tiene compensación, se inserta la suya: monto = −monto, misma fecha y misma referencia, motivo «Deshace la carga <id>
 * (ajuste <ajusteId>)». Repetirlo no inserta nada (la compensación se busca por su motivo exacto). Después la carga pasa a
 * REVERTIDO (una sola vez, como la corrección de la certificación). Con S_otros de vuelta en 0, cada dividendo vuelve a
 * su estimado (o a 0) y el CSV corregido se puede aplicar.
 * - Ensayo por defecto; con `aplicar`, una sola transacción con el mismo candado de la carga.
 * - Solo el dueño activo. Solo cargas de REGISTRO_COMISION_DIVIDENDOS en CARGADO o REVERTIDO.
 */
import { Prisma, type PrismaClient } from "@prisma/client";
import { enTodoElArchivo, recortar, type Hallazgo } from "../../datos-oficiales/registro/hallazgos";
import { tomarCandado } from "../../datos-oficiales/registro/carga";
import { buscarDueno } from "../../plan/importar/base";
import { CATEGORIA, TIPO_FUENTE, TRANSACCION, motivoAjuste } from "./guardar";
import type { ModoComision } from "./registrar";

type Tx = Prisma.TransactionClient;
type Db = PrismaClient | Tx;

export const motivoCompensacion = (cargaId: string, ajusteId: string): string => `Deshace la carga ${cargaId} (ajuste ${ajusteId})`;

export interface ConteosDeshacer {
  /** Los ajustes reales que dejó la carga. */
  readonly ajustes: number;
  readonly porCompensar: number;
  readonly yaCompensados: number;
}

export interface EntradaDeshacer {
  readonly cargaId: string;
  readonly email: string;
  readonly aplicar: boolean;
}

export type ResultadoDeshacer =
  | { readonly modo: ModoComision; readonly estado: "RECHAZADO"; readonly total: number; readonly hallazgos: readonly Hallazgo[] }
  | {
      readonly modo: ModoComision;
      /** LISTO: el ensayo tiene algo por escribir · SIN_CAMBIOS: ya estaba deshecha · APLICADO: se escribió. */
      readonly estado: "LISTO" | "SIN_CAMBIOS" | "APLICADO";
      readonly cargaId: string;
      readonly conteos: ConteosDeshacer;
    };

interface AjusteReal {
  readonly id: string;
  readonly fecha: Date;
  readonly monto: Prisma.Decimal;
  readonly referenciaEvidencia: string | null;
}

type Lectura =
  | { readonly ok: true; readonly revertida: boolean; readonly porCompensar: readonly AjusteReal[]; readonly conteos: ConteosDeshacer }
  | { readonly ok: false; readonly codigo: "CARGA_NO_ENCONTRADA" | "CARGA_NO_REVERTIBLE" };

/** Lo que la carga dejó y lo que ya está compensado. */
async function leer(db: Db, cargaId: string): Promise<Lectura> {
  const carga = await db.cargaArchivo.findUnique({ where: { id: cargaId }, select: { tipoFuente: true, estado: true } });
  // Una carga de otro tipo se trata como inexistente: este comando no dice qué cargas hay.
  if (!carga || carga.tipoFuente !== TIPO_FUENTE) return { ok: false, codigo: "CARGA_NO_ENCONTRADA" };
  if (carga.estado !== "CARGADO" && carga.estado !== "REVERTIDO") return { ok: false, codigo: "CARGA_NO_REVERTIBLE" };
  const ajustes = await db.ajusteCaja.findMany({
    where: { categoria: CATEGORIA, fuente: "EXTRACTO", motivo: motivoAjuste(cargaId) },
    select: { id: true, fecha: true, monto: true, referenciaEvidencia: true },
    orderBy: { id: "asc" },
  });
  const hechas = await db.ajusteCaja.findMany({
    where: { categoria: CATEGORIA, motivo: { in: ajustes.map((a) => motivoCompensacion(cargaId, a.id)) } },
    select: { motivo: true },
  });
  const yaHechas = new Set(hechas.map((h) => h.motivo));
  const porCompensar = ajustes.filter((a) => !yaHechas.has(motivoCompensacion(cargaId, a.id)));
  return {
    ok: true, revertida: carga.estado === "REVERTIDO", porCompensar,
    conteos: { ajustes: ajustes.length, porCompensar: porCompensar.length, yaCompensados: ajustes.length - porCompensar.length },
  };
}

const hayQueHacer = (l: Extract<Lectura, { ok: true }>): boolean => l.porCompensar.length > 0 || !l.revertida;

async function compensar(tx: Tx, cargaId: string, usuarioId: string, a: AjusteReal): Promise<void> {
  await tx.ajusteCaja.create({
    data: {
      fecha: a.fecha, monto: a.monto.neg(), categoria: CATEGORIA, fuente: "EXTRACTO", motivo: motivoCompensacion(cargaId, a.id),
      referenciaEvidencia: a.referenciaEvidencia, creadoPorId: usuarioId,
    },
    select: { id: true },
  });
}

async function aplicarEnTransaccion(tx: Tx, cargaId: string, usuarioId: string): Promise<ResultadoDeshacer> {
  await tomarCandado(tx, TIPO_FUENTE);
  await tx.$executeRaw`SET LOCAL lock_timeout = '10s'`;
  const l = await leer(tx, cargaId);
  if (!l.ok) return { modo: "APLICAR", estado: "RECHAZADO", ...recortar([enTodoElArchivo(l.codigo)]) };
  if (!hayQueHacer(l)) return { modo: "APLICAR", estado: "SIN_CAMBIOS", cargaId, conteos: l.conteos };
  for (const a of l.porCompensar) await compensar(tx, cargaId, usuarioId, a);
  if (!l.revertida) await tx.cargaArchivo.update({ where: { id: cargaId }, data: { estado: "REVERTIDO", revertidaEn: new Date(), revertidaPorId: usuarioId } });
  return { modo: "APLICAR", estado: "APLICADO", cargaId, conteos: l.conteos };
}

export async function deshacerComision(db: PrismaClient, e: EntradaDeshacer): Promise<ResultadoDeshacer> {
  const modo: ModoComision = e.aplicar ? "APLICAR" : "ENSAYO";
  const usuarioId = await buscarDueno(db, e.email);
  if (!usuarioId) return { modo, estado: "RECHAZADO", ...recortar([enTodoElArchivo("USUARIO_NO_AUTORIZADO")]) };
  if (e.aplicar) return db.$transaction((tx) => aplicarEnTransaccion(tx, e.cargaId, usuarioId), TRANSACCION);
  const l = await leer(db, e.cargaId);
  if (!l.ok) return { modo, estado: "RECHAZADO", ...recortar([enTodoElArchivo(l.codigo)]) };
  return { modo, estado: hayQueHacer(l) ? "LISTO" : "SIN_CAMBIOS", cargaId: e.cargaId, conteos: l.conteos };
}
