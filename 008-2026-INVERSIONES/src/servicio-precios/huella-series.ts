/**
 * La huella `series` del servicio inv-008-precios (PR 1 de las series en el servicio): para el vigía, que no lee la
 * base, el `hasta` del último vigente de cada serie oficial y desde cuándo cuenta como atrasada (series/aviso.ts).
 * Formato clave=valor (estado.ts), escrito de forma atómica en el directorio de estado:
 *   formato=1 · calculado=<s> · trm_hasta=AAAA-MM-DD · trm_atrasada_desde=<s de las 00:00 COT> · tpm_… · ibr_… · ipc_…
 * Sin datos: `<s>_hasta=` vacío y `<s>_atrasada_desde=0`. Nunca un valor de la serie: solo fechas e instantes.
 * - Lee con `estadoSerie` de series/leer.ts (solo SELECT), inyectado. La TRM se lee con `hoy` + el adelanto del catálogo:
 *   la vigencia de mañana, que la SFC publica por adelantado y la tarea `trm` ya guardó, cuenta como «último»; si no,
 *   la del viernes dejaría la huella atrasada desde el lunes aunque el sábado, domingo y lunes ya estén cargados.
 * - Si la base falla, devuelve el error y NO reescribe la huella anterior (el vigía sigue viendo la última buena).
 * Nunca lanza: los fallos vuelven como código (BASE_ERROR, HUELLA_ERROR) y el nombre o código del error, jamás su mensaje.
 */
import { CATALOGO, type SerieCatalogo } from "../datos-oficiales/catalogo";
import { atrasadaDesde } from "../datos-oficiales/series/aviso";
import { sumarDias } from "../plan/fechas";
import { detalleDeError } from "../precios/guardar";
import { diaIso, fechaEnBogota } from "../precios/horario";
import { ARCHIVO_SERIES, escribirAtomico, type Campos } from "./estado";

export { ARCHIVO_SERIES };

/** Lo único que la huella necesita del estado de una serie (estadoSerie de series/leer.ts lo cumple). */
export type LectorEstadoSerie = (codigo: string, hoy: Date) => Promise<{ readonly ultimo: { readonly hasta: Date } | null }>;

export interface OpcionesHuellaSeries {
  /** El directorio de estado (/estado). */
  readonly dir: string;
  readonly estadoSerie: LectorEstadoSerie;
  readonly ahora: Date;
  /** La fecha de negocio en Colombia; por defecto, la de `ahora`. */
  readonly hoy?: Date;
  /** El de 008; se inyecta solo en las pruebas. */
  readonly catalogo?: readonly SerieCatalogo[];
}

export type ResultadoHuellaSeries =
  | { readonly ok: true; readonly campos: Campos }
  | { readonly ok: false; readonly codigo: "BASE_ERROR" | "HUELLA_ERROR"; readonly detalle: string };

/** Cada serie del catálogo y su prefijo en la huella, en el orden en que se escribe. */
const PREFIJOS: ReadonlyArray<readonly [codigo: string, prefijo: string]> = [
  ["TRM", "trm"],
  ["TPM", "tpm"],
  ["IBR_3M_EA", "ibr"],
  ["IPC_INDICE", "ipc"],
];
/** Colombia es UTC−5 todo el año: las 00:00 COT de un día de negocio (medianoche UTC) son 5 horas después. */
const DESFASE_COT_MS = 5 * 60 * 60 * 1000;

const segundos = (ms: number): number => Math.floor(ms / 1000);

/** Los campos de una serie: el hasta (vacío sin datos) y el instante, en segundos, de las 00:00 COT desde el que está atrasada (0 sin datos). */
function camposDeSerie(prefijo: string, codigo: string, hasta: Date | null, catalogo: readonly SerieCatalogo[]): Campos {
  return {
    [`${prefijo}_hasta`]: hasta === null ? "" : diaIso(hasta),
    [`${prefijo}_atrasada_desde`]: hasta === null ? 0 : segundos(atrasadaDesde(codigo, hasta, catalogo).getTime() + DESFASE_COT_MS),
  };
}

/** El `hasta` del último vigente que ya empezó (a `hoy` + el adelanto de la serie), o null sin datos. */
async function hastaDe(o: OpcionesHuellaSeries, codigo: string, hoy: Date, catalogo: readonly SerieCatalogo[]): Promise<Date | null> {
  const adelanto = catalogo.find((s) => s.codigo === codigo)?.adelantoMaximoDias ?? 0;
  const estado = await o.estadoSerie(codigo, sumarDias(hoy, adelanto));
  return estado.ultimo === null ? null : estado.ultimo.hasta;
}

/**
 * Lee las cuatro series y reescribe la huella `series` en `dir`. Si cualquier lectura falla, no escribe nada.
 */
export async function calcularHuellaSeries(o: OpcionesHuellaSeries): Promise<ResultadoHuellaSeries> {
  const catalogo = o.catalogo ?? CATALOGO;
  const hoy = o.hoy ?? fechaEnBogota(o.ahora);
  let campos: Campos = { calculado: segundos(o.ahora.getTime()) };
  try {
    for (const [codigo, prefijo] of PREFIJOS) {
      campos = { ...campos, ...camposDeSerie(prefijo, codigo, await hastaDe(o, codigo, hoy, catalogo), catalogo) };
    }
  } catch (error) {
    return { ok: false, codigo: "BASE_ERROR", detalle: detalleDeError(error) };
  }
  try {
    await escribirAtomico(o.dir, ARCHIVO_SERIES, campos);
  } catch (error) {
    const codigoSistema = (error as NodeJS.ErrnoException | null)?.code;
    return { ok: false, codigo: "HUELLA_ERROR", detalle: typeof codigoSistema === "string" ? codigoSistema : detalleDeError(error) };
  }
  return { ok: true, campos };
}
