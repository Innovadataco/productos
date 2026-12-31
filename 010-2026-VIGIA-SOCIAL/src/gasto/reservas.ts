/** Las escrituras del gasto. Todas van con el bloqueo del cliente ya tomado. */
import type { Transaccion } from "@/db/con-cliente";
import { ErrorMostrable } from "@/errores";
import type { ClaseDeGasto } from "@/x/contador";
import { cicloVigente, primerCiclo, type CicloCobro } from "./ciclo-cobro";
import { cicloDeFila, ultimoCiclo, type CicloGuardado } from "./consultas";
import { diaUtc, ErrorRespuestaDeGasto, montoDe } from "./transaccion";

/** No es de X: el ciclo de lectura no debe tomarlo por una cancelación. */
export class ErrorReservaNoAbierta extends ErrorMostrable {
  constructor() {
    super("La reserva de gasto ya no está abierta; no se cambió nada.");
    this.name = "ErrorReservaNoAbierta";
  }
}

export type Cierre =
  | { readonly estado: "confirmada"; readonly costoMicroUsd: number }
  | { readonly estado: "liberada" | "dudosa" };

/**
 * El vigente, creado si aún no está. Lo calcula `ciclo-cobro.ts` desde el último guardado. El tope de lo propio
 * queda fijado en él: si el configurado baja, se baja también el fijado; si sube, rige desde el siguiente.
 */
export async function abrirCiclo(
  tx: Transaccion,
  ahora: Date,
  dia: number | undefined,
  topePropio: number,
): Promise<CicloGuardado> {
  const ultimo = await ultimoCiclo(tx);
  const vigente = ultimo ? cicloVigente(ultimo, ahora, dia) : primerCiclo(ahora, dia);
  if (!ultimo || vigente.inicio.getTime() !== ultimo.inicio.getTime()) return crearCiclo(tx, vigente, topePropio);
  if (topePropio >= ultimo.topePropioMicroUsd) return ultimo;
  await bajarTopePropio(tx, ultimo.inicio, topePropio);
  return Object.freeze({ ...ultimo, topePropioMicroUsd: topePropio });
}

async function bajarTopePropio(tx: Transaccion, inicio: Date, topePropio: number): Promise<void> {
  const filas = await tx.$executeRaw`
    UPDATE gasto_ciclo SET tope_propio_micro = ${topePropio}::bigint, actualizado_en = transaction_timestamp()
    WHERE servicio = 'x' AND inicio = ${inicio.toISOString()}::text::timestamptz`;
  if (filas !== 1) throw new ErrorRespuestaDeGasto();
}

/** El previo no se escribe: lo pone la base (disparador `gasto_ciclo_previo`). */
async function crearCiclo(tx: Transaccion, c: CicloCobro, topePropio: number): Promise<CicloGuardado> {
  const [fila] = await tx.$queryRaw<Array<Record<string, unknown>>>`
    INSERT INTO gasto_ciclo (cliente_id, servicio, inicio, fin, tope_propio_micro)
    VALUES (vs010_cliente_actual(), 'x', ${c.inicio.toISOString()}::text::timestamptz,
      ${c.fin.toISOString()}::text::timestamptz, ${topePropio}::bigint)
    RETURNING inicio, fin, total_micro, previo_micro, tope_propio_micro`;
  if (!fila) throw new ErrorRespuestaDeGasto();
  return cicloDeFila(fila);
}

async function sumarAlCiclo(tx: Transaccion, inicio: Date, deltaMicroUsd: number): Promise<void> {
  const filas = await tx.$executeRaw`
    UPDATE gasto_ciclo SET total_micro = total_micro + ${deltaMicroUsd}::bigint, actualizado_en = transaction_timestamp()
    WHERE servicio = 'x' AND inicio = ${inicio.toISOString()}::text::timestamptz`;
  if (filas !== 1) throw new ErrorRespuestaDeGasto();
}

/** Apunta la reserva abierta y la suma al peor caso. Devuelve su id. */
export async function apuntarReserva(
  tx: Transaccion,
  ciclo: CicloCobro,
  ahora: Date,
  { peor, clase }: { readonly peor: number; readonly clase: ClaseDeGasto },
): Promise<string> {
  const [fila] = await tx.$queryRaw<Array<{ id: unknown }>>`
    INSERT INTO gasto_reserva (cliente_id, servicio, ciclo_inicio, dia, abierta_en, peor_micro, propio)
    VALUES (vs010_cliente_actual(), 'x', ${ciclo.inicio.toISOString()}::text::timestamptz, ${diaUtc(ahora)}::text::date,
      ${ahora.toISOString()}::text::timestamptz, ${peor}::bigint, ${clase === "propio"}::boolean)
    RETURNING id::text AS id`;
  if (typeof fila?.id !== "string") throw new ErrorRespuestaDeGasto();
  await sumarAlCiclo(tx, ciclo.inicio, peor);
  return fila.id;
}

/** Cuánto cambia el total al cerrar: lo dudoso ya estaba contado por su peor caso. */
function ajuste(cierre: Cierre, peor: number): number {
  if (cierre.estado === "confirmada") return cierre.costoMicroUsd - peor;
  return cierre.estado === "liberada" ? -peor : 0;
}

/** Exactamente una fila abierta; ajusta el ciclo de la reserva, no el actual. */
export async function cerrarReserva(tx: Transaccion, id: string, cierre: Cierre, ahora: Date): Promise<void> {
  const costo = cierre.estado === "confirmada" ? cierre.costoMicroUsd : null;
  const filas = await tx.$queryRaw<Array<{ ciclo_inicio: unknown; peor_micro: unknown }>>`
    UPDATE gasto_reserva SET estado = ${cierre.estado}, costo_micro = ${costo}::bigint,
      cerrada_en = ${ahora.toISOString()}::text::timestamptz
    WHERE id = ${id}::text::uuid AND estado = 'abierta'
    RETURNING ciclo_inicio, peor_micro`;
  const [fila] = filas;
  if (filas.length !== 1 || !fila) throw new ErrorReservaNoAbierta();
  if (!(fila.ciclo_inicio instanceof Date)) throw new ErrorRespuestaDeGasto();
  await sumarAlCiclo(tx, fila.ciclo_inicio, ajuste(cierre, montoDe(fila.peor_micro)));
}
