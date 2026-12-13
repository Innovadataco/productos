/**
 * Historial de dividendos de Yahoo Finance (`<NEMO>.CL`, COP): `GET /v8/finance/chart/<NEMO>.CL?interval=1d&range=5y&events=div`.
 * Es el mismo endpoint no oficial de los cierres y del intradía, con las mismas condiciones: solo los dos hosts de la lista blanca
 * (`urlBaseYahoo`), sin seguir redirecciones, con plazo total y tope de bytes (`src/lib/http-acotado.ts`); cualquier fallo vuelve como
 * código (nunca lanza). Sin `events` (una especie sin dividendos en 5 años) NO es falla: 0 dividendos. Es una fuente NO oficial: lo que trae se muestra como «por verificar», nunca como dato del dueño.
 * - La hora del evento es el epoch tal cual (`instante`, con su hora): no se calcula ni se redondea a un día. Si el evento trae `date`
 *   y no coincide con su clave, se descarta.
 * - Una respuesta rara se rechaza ENTERA: moneda que no es COP (YAHOO_MONEDA_NO_COP), sin resultado (YAHOO_SIN_DATOS),
 *   `dividends` que no es un objeto o con más de 200 eventos (YAHOO_FORMATO).
 * - Un evento defectuoso NO tumba a los demás: se descarta y se cuenta con un código fijo (EVENTO_VALOR, EVENTO_FECHA, EVENTO_FORMATO),
 *   sin valores ni fechas. Valor válido: número finito, mayor que 0, hasta 10.000.000 y con a lo sumo 6 decimales (las CHECK de la
 *   tabla). Fecha válida: entera, de menos de 6 años y no del futuro (con un minuto de tolerancia): lo demás lo rechazaría el
 *   disparador de la base y tumbaría el INSERT de toda la especie.
 */
import { pedirJsonAcotado } from "../../lib/http-acotado";
import { urlBaseYahoo } from "../../precios/intradia/url";
import { SIMBOLO_RE } from "../../precios/intradia/yahoo";
import { PRECIO_MAXIMO_COP, type Buscar } from "../../precios/yahoo";

export const EVENTOS_MAXIMOS_DIVIDENDOS = 200;
export const BYTES_MAXIMOS_DIVIDENDOS = 1024 * 1024;
const TIEMPO_MAXIMO_MS = 10_000;
const ESCALA_VALOR = 6;
const MS_POR_SEGUNDO = 1000;
/** Tolerancia de reloj con el futuro: la misma de los disparadores de la base (un minuto). */
const MARGEN_FUTURO_MS = 60_000;
/** El pedido es de 5 años; la base rechaza lo de más de 6. */
const ANTIGUEDAD_MAXIMA_ANIOS = 6;

export interface DividendoYahoo {
  readonly instante: Date;
  /** Texto decimal canónico (hasta 6 decimales). */
  readonly valor: string;
}

export type ResultadoDividendos =
  | {
      readonly ok: true;
      readonly dividendos: DividendoYahoo[];
      /** Un código por evento descartado, sin valores ni fechas. */
      readonly descartados: string[];
    }
  | { readonly ok: false; readonly codigo: string };

interface RespuestaChart {
  chart?: { result?: { meta?: { currency?: string }; events?: { dividends?: unknown } }[] | null };
}

const esObjeto = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

/** El valor como texto decimal canónico, o null si no cumple la CHECK de la tabla (> 0, hasta el tope, hasta 6 decimales). */
function valorCanonico(n: unknown): string | null {
  if (typeof n !== "number" || !Number.isFinite(n) || n <= 0 || n > PRECIO_MAXIMO_COP) return null;
  const texto = n.toFixed(ESCALA_VALOR);
  if (Number(texto) !== n) return null;
  const limpio = texto.includes(".") ? texto.replace(/\.?0+$/, "") : texto;
  return limpio === "" || limpio === "0" ? null : limpio;
}

/** El epoch (segundos enteros, positivo) del evento: su clave, y su `date` si viene debe ser el mismo número. null si no es válido. */
function epochDelEvento(clave: string, evento: Record<string, unknown>): number | null {
  const deClave = /^\d{1,12}$/.test(clave) ? Number(clave) : Number.NaN;
  if (!Number.isSafeInteger(deClave) || deClave <= 0) return null;
  const fecha = evento.date;
  if (fecha === undefined) return deClave;
  return typeof fecha === "number" && fecha === deClave ? deClave : null;
}

function dentroDeLaVentana(instante: Date, ahora: Date): boolean {
  const limiteViejo = new Date(ahora.getTime());
  limiteViejo.setUTCFullYear(limiteViejo.getUTCFullYear() - ANTIGUEDAD_MAXIMA_ANIOS);
  return instante.getTime() <= ahora.getTime() + MARGEN_FUTURO_MS && instante.getTime() >= limiteViejo.getTime();
}

/** Puro: la respuesta de /v8/finance/chart con events=div → los dividendos válidos (ordenados por instante, sin repetir) y los códigos de los descartados. */
export function parsearDividendosYahoo(cuerpo: unknown, ahora: Date): ResultadoDividendos {
  const r = (cuerpo as RespuestaChart | null | undefined)?.chart?.result?.[0];
  if (!r) return { ok: false, codigo: "YAHOO_SIN_DATOS" };
  if (r.meta?.currency !== "COP") return { ok: false, codigo: "YAHOO_MONEDA_NO_COP" };
  const crudos: unknown = r.events?.dividends;
  // Verificado con Yahoo real: una especie sin dividendos en el período responde SIN la clave `events`. No es una falla: 0 dividendos.
  if (crudos === undefined || crudos === null) return { ok: true, dividendos: [], descartados: [] };
  if (!esObjeto(crudos)) return { ok: false, codigo: "YAHOO_FORMATO" };
  const pares = Object.entries(crudos);
  if (pares.length > EVENTOS_MAXIMOS_DIVIDENDOS) return { ok: false, codigo: "YAHOO_FORMATO" };

  const porInstante = new Map<number, DividendoYahoo>();
  const descartados: string[] = [];
  for (const [clave, evento] of pares) {
    if (!esObjeto(evento)) {
      descartados.push("EVENTO_FORMATO");
      continue;
    }
    const epoch = epochDelEvento(clave, evento);
    const instante = epoch === null ? null : new Date(epoch * MS_POR_SEGUNDO);
    if (instante === null || !dentroDeLaVentana(instante, ahora) || porInstante.has(instante.getTime())) {
      descartados.push("EVENTO_FECHA");
      continue;
    }
    const valor = valorCanonico(evento.amount);
    if (valor === null) {
      descartados.push("EVENTO_VALOR");
      continue;
    }
    porInstante.set(instante.getTime(), { instante, valor });
  }
  return { ok: true, dividendos: [...porInstante.values()].sort((a, b) => a.instante.getTime() - b.instante.getTime()), descartados };
}

export interface OpcionesDividendos {
  /** La URL base de Yahoo (por configuración), p. ej. «https://query1.finance.yahoo.com». */
  readonly baseUrl: string;
  readonly buscar: Buscar;
  readonly ahora: Date;
}

/** Pide 5 años de eventos de dividendos de un símbolo. No lanza: los fallos vuelven como código. */
export async function obtenerDividendosYahoo(simbolo: string, opciones: OpcionesDividendos): Promise<ResultadoDividendos> {
  if (!SIMBOLO_RE.test(simbolo)) return { ok: false, codigo: "SIMBOLO_INVALIDO" };
  const base = urlBaseYahoo(opciones.baseUrl);
  if (base === null) return { ok: false, codigo: "DIVIDENDOS_URL_INVALIDA" };
  const url = `${base}/v8/finance/chart/${encodeURIComponent(simbolo)}?interval=1d&range=5y&events=div`;
  const r = await pedirJsonAcotado(opciones.buscar, url, { prefijo: "YAHOO", headers: { "User-Agent": "Mozilla/5.0" }, bytesMaximos: BYTES_MAXIMOS_DIVIDENDOS, tiempoMaximoMs: TIEMPO_MAXIMO_MS });
  return r.ok ? parsearDividendosYahoo(r.datos, opciones.ahora) : r;
}
