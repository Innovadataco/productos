import "server-only";
/**
 * El lector PROPIO de la señal 5 · precio frente a su historia (spec §1c:130-138; E3b (a), A4): de UNA especie, los cierres de Yahoo (la constante de precios/guardar.ts), vigentes, en COP y hasta `hoy` (el mismo de la
 * simulación y de la señal), se tenga o no la especie, DENTRO DE LA VENTANA de la señal: fecha en (hoy−365, hoy]. Ascendentes, uno por día.
 * No es el lector de las señales 6 y 8 (`leerCierresDeSenales`: los 250 más nuevos, orderBy DESC + take 250, que no se toca) por una razón de corrección (R4 del plan): la 5 muestra el máximo y el mínimo de 52 semanas y cuántos
 * cierres usó, y un `take` de 250 recortaría los días más viejos de la ventana cuando hay más de 250 cierres en ella. Aquí NO hay `take`: el filtro de fuente deja un cierre por día (índice único parcial por especie, fecha y fuente),
 * así que la ventana trae a lo más 365 filas; la propia fecha acota la lectura. El `where` es el del otro lector en todo salvo la fecha (una prueba de contrato lo compara).
 * Se lee solo `fecha` y `precio` (el `estado` no importa a la 5: los NO_VERIFICADO entran sin reetiquetar, como en el otro lector). Solo lee `precio_cierre`: no escribe ni toca nada más.
 */
import type { Prisma } from "@prisma/client";
import { FUENTE } from "@/precios/guardar";
import { VENTANA_DIAS_HISTORIA } from "@/operar/senales/minimo-cierres";
import type { CierreDelDia } from "@/operar/senales/tendencia";

const DIA_MS = 86_400_000;

/** Solo lo que el lector usa del cliente: acepta la transacción, el cliente de la foto o un doble de prueba. */
type LectorDeCierres = { readonly precioCierre: Pick<Prisma.TransactionClient["precioCierre"], "findMany"> };

export async function leerCierresDeLaVentana(tx: LectorDeCierres, instrumentoId: string, hoy: Date): Promise<readonly CierreDelDia[]> {
  const filas = await tx.precioCierre.findMany({
    where: { instrumentoId, fuente: FUENTE, reemplazadoEn: null, moneda: "COP", fecha: { gt: new Date(hoy.getTime() - VENTANA_DIAS_HISTORIA * DIA_MS), lte: hoy } },
    select: { fecha: true, precio: true },
    orderBy: [{ fecha: "asc" }],
  });
  return filas.map((f) => ({ dia: f.fecha.toISOString().slice(0, 10), precio: f.precio }));
}
