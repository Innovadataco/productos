/**
 * Configuración del segundo ciclo del servicio de precios (precios cada minuto durante la rueda): variables de entorno con
 * valores por omisión. Todas son opcionales; sin ellas el ciclo intradía queda APAGADO y el resto de los valores es el que se describe aquí.
 *   INV_INTRADIA_ENCENDIDO      1/true o 0/false (por omisión, APAGADO). El interruptor: solo 1 o true encienden; vacío, ausente o un
 *                               valor raro APAGAN (falla cerrada; el valor raro deja aviso).
 *   INV_INTRADIA_CICLO_SEG      segundos entre ciclos, de 30 a 3600 (por omisión, 60).
 *   INV_INTRADIA_DESDE_COT      HH:MM de Colombia desde el que se trae (por omisión, 09:30: la apertura de la BVC).
 *   INV_INTRADIA_HASTA_COT      HH:MM de Colombia hasta el que se trae, sin incluirlo (por omisión, 16:25: el cierre de las
 *                               16:00 más la cola del retraso de Yahoo, que entrega con 16 a 30 min de retraso (rango medido); nunca después de las 17:30,
 *                               para no cruzarse con la corrida de las 18:00). La rueda va de 9:30 a 16:00 con el horario de
 *                               invierno de Nueva York y, según fuentes secundarias, de 8:30 a 15:00 con el de verano: por
 *                               verificar con la BVC; con ese horario se cambian estas dos variables.
 *   INV_INTRADIA_FINAL_COT      HH:MM de Colombia del pedido final del día (por omisión, 17:10): una corrida extra y única, con la que Yahoo ya
 *                               publicó la subasta de cierre y las correcciones del día. Debe ser posterior a HASTA y anterior a las 17:30
 *                               (la corrida de las 18:00 no se cruza); si no, cae a 17:10 con un aviso. Si HASTA llega a las 17:10 o más y no se
 *                               fija esta hora, no hay pedido final (con aviso).
 *   INV_INTRADIA_PAUSA_MS       milisegundos entre una petición y la siguiente dentro de un ciclo, de 0 a 5000 (por omisión, 500).
 *   INV_INTRADIA_RETENCION_DIAS días que se conservan las barras, de 60 a 365 (por omisión, 60: la base no deja borrar lo más
 *                               joven que 60, y 60 días corridos son siempre al menos 30 días hábiles).
 *   INV_INTRADIA_HOST_YAHOO     el host de Yahoo: query1 o query2 (por omisión, query1). Lista fija (HOSTS_YAHOO_INTRADIA): no hay URL
 *                               libre; cualquier otro valor da INTRADIA_URL_INVALIDA, cae a query1 y deja un aviso.
 * Lo inválido cae al valor por omisión y deja un aviso que NO repite lo que llegó (puede ser un valor que no debe verse en el
 * log); el interruptor, ante la duda, apaga.
 */
import { HOSTS_YAHOO_INTRADIA } from "../precios/intradia/url";

export interface ConfigIntradia {
  readonly encendido: boolean;
  readonly cicloMs: number;
  /** Minutos desde la medianoche de Colombia. */
  readonly desdeMin: number;
  readonly hastaMin: number;
  /** Minutos de Colombia del pedido final del día (después de `hastaMin` y antes de las 17:30); null si no cabe ninguno (con aviso). */
  readonly finalMin: number | null;
  readonly pausaMs: number;
  readonly urlYahoo: string;
  readonly retencionDias: number;
  readonly avisos: readonly string[];
}

export const CONFIG_INTRADIA_POR_OMISION: ConfigIntradia = Object.freeze({
  encendido: false,
  cicloMs: 60_000,
  desdeMin: 9 * 60 + 30,
  hastaMin: 16 * 60 + 25,
  finalMin: 17 * 60 + 10,
  pausaMs: 500,
  urlYahoo: `https://${HOSTS_YAHOO_INTRADIA.query1}`,
  retencionDias: 60,
  avisos: Object.freeze([]) as readonly string[],
});

const HASTA_MAXIMO_MIN = 17 * 60 + 30;
const HORA_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const ENTERO_RE = /^\d{1,6}$/;
type Entorno = Readonly<Record<string, string | undefined>>;

/** Lo que hay en la variable, sin espacios en los extremos; null si no está o está vacía (= usar la omisión, sin aviso). */
function valorDe(env: Entorno, nombre: string): string | null {
  const v = env[nombre]?.trim();
  return v === undefined || v === "" ? null : v;
}

/** Un entero en [min, max]; si no está, null sin aviso; si es inválido, null y el aviso. */
function enteroEn(env: Entorno, nombre: string, min: number, max: number, avisos: string[]): number | null {
  const v = valorDe(env, nombre);
  if (v === null) return null;
  const n = ENTERO_RE.test(v) ? Number(v) : Number.NaN;
  if (Number.isInteger(n) && n >= min && n <= max) return n;
  avisos.push(`${nombre} inválida (entero de ${min} a ${max}): se usa el valor por omisión`);
  return null;
}

function interruptor(env: Entorno, avisos: string[]): boolean {
  const v = valorDe(env, "INV_INTRADIA_ENCENDIDO")?.toLowerCase();
  if (v === undefined) return CONFIG_INTRADIA_POR_OMISION.encendido;
  if (v === "1" || v === "true") return true;
  if (v === "0" || v === "false") return false;
  avisos.push("INV_INTRADIA_ENCENDIDO inválida (1 o 0): el ciclo intradía queda APAGADO");
  return false;
}

/** Minutos desde la medianoche de «HH:MM»; null si no está; NaN si es inválida (con aviso). */
function horaEn(env: Entorno, nombre: string, avisos: string[]): number | null {
  const v = valorDe(env, nombre);
  if (v === null) return null;
  const m = HORA_RE.exec(v);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  avisos.push(`${nombre} inválida (HH:MM de Colombia)`);
  return Number.NaN;
}

function ventana(env: Entorno, avisos: string[]): { desdeMin: number; hastaMin: number } {
  const omision = { desdeMin: CONFIG_INTRADIA_POR_OMISION.desdeMin, hastaMin: CONFIG_INTRADIA_POR_OMISION.hastaMin };
  const desde = horaEn(env, "INV_INTRADIA_DESDE_COT", avisos);
  const hasta = horaEn(env, "INV_INTRADIA_HASTA_COT", avisos);
  if ((desde !== null && Number.isNaN(desde)) || (hasta !== null && Number.isNaN(hasta))) return omision;
  const d = desde ?? omision.desdeMin;
  const h = hasta ?? omision.hastaMin;
  if (d >= h || h > HASTA_MAXIMO_MIN) {
    avisos.push("La ventana intradía es inválida (desde antes de hasta, y hasta no después de las 17:30): se usa la de por omisión");
    return omision;
  }
  return { desdeMin: d, hastaMin: h };
}

/** La hora del pedido final: posterior a `hastaMin` y anterior a las 17:30; si la variable no sirve, la omisión, y si ni esa cabe, null (con aviso). */
function horaFinal(env: Entorno, hastaMin: number, avisos: string[]): number | null {
  const leida = horaEn(env, "INV_INTRADIA_FINAL_COT", avisos);
  const cabe = (m: number): boolean => m > hastaMin && m < HASTA_MAXIMO_MIN;
  if (leida !== null && !Number.isNaN(leida)) {
    if (cabe(leida)) return leida;
    avisos.push("INV_INTRADIA_FINAL_COT debe ser posterior a INV_INTRADIA_HASTA_COT y anterior a las 17:30: se usa la de por omisión");
  }
  const omision = CONFIG_INTRADIA_POR_OMISION.finalMin;
  if (omision !== null && cabe(omision)) return omision;
  avisos.push("No hay hora posible para el pedido final (INV_INTRADIA_HASTA_COT llega a las 17:10 o más): no se hace el pedido final");
  return null;
}

/** La URL base de Yahoo según el selector (query1 o query2); cualquier otro valor cae a query1 con el aviso. */
function url(env: Entorno, avisos: string[]): string {
  const v = valorDe(env, "INV_INTRADIA_HOST_YAHOO");
  if (v === null) return CONFIG_INTRADIA_POR_OMISION.urlYahoo;
  if (Object.hasOwn(HOSTS_YAHOO_INTRADIA, v)) return `https://${HOSTS_YAHOO_INTRADIA[v as keyof typeof HOSTS_YAHOO_INTRADIA]}`;
  avisos.push("INTRADIA_URL_INVALIDA: INV_INTRADIA_HOST_YAHOO inválida (query1 o query2): se usa query1");
  return CONFIG_INTRADIA_POR_OMISION.urlYahoo;
}

export function leerConfigIntradia(env: Entorno): ConfigIntradia {
  const avisos: string[] = [];
  const encendido = interruptor(env, avisos);
  const ciclo = enteroEn(env, "INV_INTRADIA_CICLO_SEG", 30, 3600, avisos);
  const pausa = enteroEn(env, "INV_INTRADIA_PAUSA_MS", 0, 5000, avisos);
  const dias = enteroEn(env, "INV_INTRADIA_RETENCION_DIAS", 60, 365, avisos);
  const { desdeMin, hastaMin } = ventana(env, avisos);
  return {
    encendido,
    cicloMs: ciclo === null ? CONFIG_INTRADIA_POR_OMISION.cicloMs : ciclo * 1000,
    desdeMin,
    hastaMin,
    finalMin: horaFinal(env, hastaMin, avisos),
    pausaMs: pausa ?? CONFIG_INTRADIA_POR_OMISION.pausaMs,
    urlYahoo: url(env, avisos),
    retencionDias: dias ?? CONFIG_INTRADIA_POR_OMISION.retencionDias,
    avisos,
  };
}
