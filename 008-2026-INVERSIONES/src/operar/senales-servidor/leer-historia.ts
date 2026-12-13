import "server-only";
/**
 * El lector de la historia de cierres de las señales (spec §1c:130-136; E2-GATE1 D4 y R1): de UNA especie, los cierres de Yahoo (la constante de precios/guardar.ts), vigentes,
 * en COP y hasta `hoy` (el mismo de la simulación), se tenga o no la especie. La ventana son los 250 cierres MÁS NUEVOS (`orderBy` fecha DESC + `take` 250) y luego se ordenan
 * ascendentes en memoria: la σ de la señal 6 promedia toda la serie que recibe, así que la ventana la fija este lector. Se lee el `estado` sin filtrar por él (los NO_VERIFICADO entran,
 * sin reetiquetar) y `noVerificados` cuenta sobre esa misma ventana. El filtro de fuente garantiza un cierre por día (índice único vigente por especie, fecha y fuente).
 * Solo lee `precio_cierre`: no escribe ni toca nada más.
 */
import type { Prisma } from "@prisma/client";
import { FUENTE } from "@/precios/guardar";
import { MINIMO_CIERRES_TENDENCIA, type CierreDelDia } from "@/operar/senales/tendencia";

export interface HistoriaDeSenales {
  readonly cierres: readonly CierreDelDia[];
  /** De los `cierres` devueltos, cuántos son NO_VERIFICADO. */
  readonly noVerificados: number;
}

/** Solo lo que el lector usa del cliente: acepta la transacción, el cliente de la foto o un doble de prueba. */
type LectorDeCierres = { readonly precioCierre: Pick<Prisma.TransactionClient["precioCierre"], "findMany"> };

export async function leerCierresDeSenales(tx: LectorDeCierres, instrumentoId: string, hoy: Date): Promise<HistoriaDeSenales> {
  const filas = await tx.precioCierre.findMany({
    where: { instrumentoId, fuente: FUENTE, reemplazadoEn: null, moneda: "COP", fecha: { lte: hoy } },
    select: { fecha: true, precio: true, estado: true },
    orderBy: [{ fecha: "desc" }],
    take: MINIMO_CIERRES_TENDENCIA,
  });
  const ascendentes = [...filas].reverse();
  return {
    cierres: ascendentes.map((f) => ({ dia: f.fecha.toISOString().slice(0, 10), precio: f.precio })),
    noVerificados: ascendentes.filter((f) => f.estado === "NO_VERIFICADO").length,
  };
}
