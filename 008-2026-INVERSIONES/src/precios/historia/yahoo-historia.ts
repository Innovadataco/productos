/**
 * Historia diaria de Yahoo (E2b-Y): el mismo pedido de `yahoo.ts` (`<NEMO>.CL`, COP, cierre sin ajustar) con `period1`/`period2`
 * del rango, `interval=1d` y `events=split`, y dos exigencias más:
 * - `meta.dataGranularity` tiene que ser `1d`: si Yahoo baja la granularidad, la serie no es de ruedas diarias (YAHOO_GRANULARIDAD).
 * - Un solo pedido por especie, con `period1` en 2000-01-01 (no en --desde): lo anterior a --desde no se carga, solo se cuenta.
 * - Ningún split desde --desde: Yahoo ajusta el cierre por splits y la historia quedaría mezclada con precios de otra escala;
 *   la especie queda fuera (YAHOO_CON_SPLIT). Un split anterior a --desde no la saca (no se carga nada de antes), y uno sin
 *   fecha legible cuenta como del rango (no se adivina). Una respuesta con splits que no tiene la forma esperada es YAHOO_FORMATO.
 * - `meta.symbol` tiene que ser el símbolo pedido: si no (o falta), la especie queda fuera (YAHOO_SIMBOLO_DISTINTO).
 * Todo lo que ya valida `parsearYahoo` (moneda COP, largos, topes, volumen) sigue valiendo, y va primero.
 */
import { pedirJsonAcotado } from "../../lib/http-acotado";
import { BYTES_MAXIMOS_YAHOO, SIMBOLO_RE, TIEMPO_MAXIMO_MS, parsearYahoo, type Buscar, type ResultadoYahoo } from "../yahoo";

const GRANULARIDAD_DIARIA = "1d";
const DIA_S = 24 * 60 * 60;
/** Inicio fijo del pedido (~26 años con 6.900 barras caben en los topes compartidos de yahoo.ts). */
const INICIO_PEDIDO = new Date(Date.UTC(2000, 0, 1));
interface ResultadoCrudo {
  readonly meta?: { readonly dataGranularity?: unknown; readonly symbol?: unknown };
  readonly events?: { readonly splits?: unknown } | null;
}

/** Instante de un split (segundos Unix): su `date`, o su clave; NaN si no se puede leer (entonces cuenta como del rango). */
function segundosDeSplit(clave: string, valor: unknown): number {
  const fecha = (valor as { date?: unknown } | null)?.date;
  return typeof fecha === "number" && Number.isFinite(fecha) ? fecha : /^\d+$/.test(clave) ? Number(clave) : Number.NaN;
}

/** ¿Hay splits desde `desde`? «raro» si la sección trae algo que no es un objeto. */
function splitsDe(r: ResultadoCrudo, desde: Date): "ninguno" | "hay" | "raro" {
  const splits = r.events?.splits;
  if (splits === undefined || splits === null) return "ninguno";
  if (typeof splits !== "object" || Array.isArray(splits)) return "raro";
  const minimo = desde.getTime() / 1000;
  return Object.entries(splits).some(([clave, valor]) => !(segundosDeSplit(clave, valor) < minimo)) ? "hay" : "ninguno";
}

export function parsearHistoria(cuerpo: unknown, simbolo: string, desde: Date): ResultadoYahoo {
  const base = parsearYahoo(cuerpo);
  if (!base.ok) return base;
  const r = (cuerpo as { chart: { result: ResultadoCrudo[] } }).chart.result[0]!;
  if (r.meta?.symbol !== simbolo) return { ok: false, codigo: "YAHOO_SIMBOLO_DISTINTO" };
  if (r.meta?.dataGranularity !== GRANULARIDAD_DIARIA) return { ok: false, codigo: "YAHOO_GRANULARIDAD" };
  const splits = splitsDe(r, desde);
  if (splits === "raro") return { ok: false, codigo: "YAHOO_FORMATO" };
  return splits === "hay" ? { ok: false, codigo: "YAHOO_CON_SPLIT" } : base;
}

/** Pide la serie diaria desde 2000-01-01 hasta `hasta` (incluida), con sus splits; `desde` solo fija desde dónde cuentan los splits. No lanza: los fallos vuelven como código. */
export async function obtenerHistoria(simbolo: string, desde: Date, hasta: Date, buscar: Buscar): Promise<ResultadoYahoo> {
  if (!SIMBOLO_RE.test(simbolo)) return { ok: false, codigo: "SIMBOLO_INVALIDO" };
  const p1 = Math.floor(Math.min(desde.getTime(), INICIO_PEDIDO.getTime()) / 1000);
  const p2 = Math.floor(hasta.getTime() / 1000) + DIA_S;
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(simbolo)}?interval=${GRANULARIDAD_DIARIA}&period1=${p1}&period2=${p2}&events=split`;
  const r = await pedirJsonAcotado(buscar, url, { prefijo: "YAHOO", headers: { "User-Agent": "Mozilla/5.0" }, bytesMaximos: BYTES_MAXIMOS_YAHOO, tiempoMaximoMs: TIEMPO_MAXIMO_MS });
  return r.ok ? parsearHistoria(r.datos, simbolo, desde) : r;
}
