/**
 * Las series que 008 trae del SDMX del Banco de la República (fase C, C2c): la TPM y la IBR_3M_EA. Salen del catálogo
 * (src/datos-oficiales/catalogo.ts), que es la única fuente de verdad: su `fuente` dice `banrep:<DATAFLOW>.<MEASURE>.<UNIT>`
 * y de ahí sale qué serie se toma del XML (MEASURE y UNIT_MEASURE de la SeriesKey, con FREQ=D). El dataflow que de verdad se pide no es
 * el de la `fuente` (que conserva el nombre viejo como identidad de la serie en la base y en el CSV, INV-SPEC-25): sale de
 * un mapa congelado, catálogo → real. Una fuente de BanRep que no tenga esa forma, o cuyo dataflow no esté en el mapa,
 * deja el catálogo entero inválido: nunca se adivina qué pedir.
 * Aquí también viven los códigos y el tipo del fallo, para que argumentos y reporte no arrastren el lector XML
 * (tests/unit/lib/lectores-candado.test.ts: solo los exportadores lo alcanzan).
 */
import { CATALOGO, type SerieCatalogo } from "../catalogo";

/**
 * El servicio SDMX vigente de BanRep (el del portal SUAMECA; nsiws, REST, SDMX-ML 2.1). El viejo (nsi-jax-ws) está retirado
 * desde noviembre de 2026: responde una página de mantenimiento a todo (BANREP_MANTENIMIENTO). Verificado el 2026-12-27.
 */
export const URL_BASE_BANREP = "https://totoro.banrep.gov.co/sdmx/rest/data";
/** La agencia de los dataflows del servicio vigente. */
export const AGENCIA_BANREP = "BANREP.CIE";
/**
 * Del dataflow de la `fuente` del catálogo (el nombre viejo, que es la identidad de la serie) al dataflow real que se pide
 * y que trae la cabecera del XML. Toda fuente de BanRep del catálogo debe estar aquí (tests/unit/datos-oficiales/banrep-series.test.ts).
 */
export const DATAFLOW_REAL_BANREP: Readonly<Record<string, string>> = Object.freeze({
  DF_CBR_DAILY_HIST: "DF_TPM",
  DF_IBR_DAILY_HIST: "DF_IBR",
});
const PREFIJO_FUENTE = "banrep:";
/** `banrep:` + dataflow (`DF_…`) + MEASURE + UNIT_MEASURE: mayúsculas, dígitos y `_`, sin nada que cambie la URL. */
const FUENTE_BANREP = /^banrep:(DF_[A-Z0-9_]{1,40})\.([A-Z0-9_]{1,20})\.([A-Z0-9_]{1,10})$/;

export interface SerieBanrep {
  readonly codigo: string;
  readonly catalogo: SerieCatalogo;
  /** El dataflow REAL: el que va en la URL y el que se compara con la cabecera del XML (sale del mapa). */
  readonly dataflow: string;
  /** El dataflow de la `fuente` del catálogo (el nombre viejo): solo la identidad de la serie, nunca se pide. */
  readonly dataflowCatalogo: string;
  /** El MEASURE de la SeriesKey (la `fuente` lo llama así desde el SDMX nuevo; antes SUBJECT). */
  readonly sujeto: string;
  /** El UNIT_MEASURE de la SeriesKey. */
  readonly unidad: string;
}

export type SeriesBanrep =
  | { readonly ok: true; readonly series: readonly SerieBanrep[] }
  | { readonly ok: false; readonly codigo: "BANREP_CATALOGO_INVALIDO" };

/**
 * Los fallos de la fuente. Los del pedido salen de pedirBytesAcotado (RED, HTTP_<n>, FORMATO, TIPO) y del bloqueo
 * (BLOQUEADO) y de la página de mantenimiento (MANTENIMIENTO); los demás, del lector del SDMX. Ninguno lleva nada de la respuesta.
 */
export type CodigoBanrep =
  | "BANREP_RED" | `BANREP_HTTP_${number}` | "BANREP_FORMATO" | "BANREP_TIPO" | "BANREP_BLOQUEADO" | "BANREP_MANTENIMIENTO" | "BANREP_XML" | "BANREP_ERROR_SDMX" | "BANREP_NO_SDMX"
  | "BANREP_OTRO_DATAFLOW" | "BANREP_TRUNCADO" | "BANREP_SERIE_AUSENTE" | "BANREP_SERIE_REPETIDA" | "BANREP_SERIE_DISTINTA"
  | "BANREP_UNIDAD_DUDOSA" | "BANREP_OBS_INVALIDA" | "BANREP_AMBIGUO" | "BANREP_ERROR_INTERNO";

/**
 * `detalle` es fijo, nunca de la respuesta: «HTML» o «HTTP_403»/«HTTP_429» (bloqueo), un código XML_* del
 * lector (BANREP_XML) o el `code` numérico de un error SDMX.
 */
export interface FalloBanrep {
  readonly ok: false;
  readonly codigo: CodigoBanrep;
  readonly detalle: string | null;
}

export const falloBanrep = (codigo: CodigoBanrep, detalle: string | null = null): FalloBanrep => Object.freeze({ ok: false, codigo, detalle });

function serieDe(s: SerieCatalogo): SerieBanrep | null {
  const m = FUENTE_BANREP.exec(s.fuente);
  if (!m || !Object.hasOwn(DATAFLOW_REAL_BANREP, m[1]!)) return null;
  return Object.freeze({ codigo: s.codigo, catalogo: s, dataflow: DATAFLOW_REAL_BANREP[m[1]!]!, dataflowCatalogo: m[1]!, sujeto: m[2]!, unidad: m[3]! });
}

/** Las series del catálogo cuya fuente es de BanRep, en su orden. `catalogo` se inyecta solo en las pruebas. */
export function seriesBanrep(catalogo: readonly SerieCatalogo[] = CATALOGO): SeriesBanrep {
  const deBanrep = catalogo.filter((s) => s.fuente.startsWith(PREFIJO_FUENTE));
  const series = deBanrep.map(serieDe);
  if (series.some((s) => s === null)) return { ok: false, codigo: "BANREP_CATALOGO_INVALIDO" };
  return { ok: true, series: Object.freeze(series as SerieBanrep[]) };
}

/** La serie de BanRep con ese código exacto, o undefined (tampoco si el catálogo es inválido). */
export function serieBanrep(codigo: string, catalogo: readonly SerieCatalogo[] = CATALOGO): SerieBanrep | undefined {
  const r = seriesBanrep(catalogo);
  return r.ok ? r.series.find((s) => s.codigo === codigo) : undefined;
}

/**
 * La URL pública de la descarga: el dataflow real entero (todas sus series: la que se toma se elige en el XML) desde el
 * año de `desde`, con la agencia `BANREP.CIE`. Es la forma probada de SUAMECA: el WAF de BanRep rechaza las otras. Es la
 * misma URL que el dueño abre en su navegador si BanRep bloquea.
 */
export function urlBanrep(serie: SerieBanrep, desde: Date): string {
  return `${URL_BASE_BANREP}/${AGENCIA_BANREP},${serie.dataflow}/all/ALL/?startPeriod=${desde.getUTCFullYear()}`;
}
