/**
 * Señal 5 · precio frente a su historia (D-039 §1; E3b). Muestra el máximo y el mínimo de 52 semanas, las medias de 50 y de 200 cierres y la
 * distancia del precio de la orden a cada una. AVISA si el precio de la orden queda a MENOS del umbral (estricto, 10 % de la fila) del máximo o
 * del mínimo; sobre el máximo y bajo el mínimo también avisa (queda aún más cerca). Las medias solo se muestran: no avisan.
 *
 * Entra la serie de cierres de UNA especie, ya leída (día ascendente, sin repetir, precio > 0; el lector de la base es de otra fase), el día de hoy
 * (el reloj lo pone quien llama: esto es una función pura) y el precio de la orden. La ventana es (hoy−365, hoy]: los últimos 365 días incluyen hoy;
 * el cierre de hace 364 días entra y el de hace 365 no. Con menos de 200 cierres dentro de la ventana: SIN_DATO «HISTORIA_INSUFICIENTE».
 * SIN fila de umbrales (`umbrales: null`): SIN_DATO «SIN_UMBRALES» (GATE #3), que gana sobre la historia insuficiente.
 * Las distancias van contra el PRECIO DE LA ORDEN, nunca contra el último cierre:
 *   máximo: (máx − P) / máx × 100 · mínimo: (P − mín) / mín × 100 · medias: (P − media) / media × 100.
 * Negativa quiere decir fuera del rango (sobre el máximo, bajo el mínimo). El valor dice qué extremo está más cerca y cuánto. Si el máximo o el
 * mínimo se repiten en varios días, queda el día más reciente. Un cierre posterior a hoy, una serie desordenada o un precio inválido son un
 * defecto de quien llama (RangeError). Los textos de pantalla no son de esta señal.
 */
import { Prisma } from "@prisma/client";
import { CIFRAS_ORDEN } from "./cifras-orden";
import { CIEN, PRECIO_ESCALA, senalConUmbral, senalSinDato, texto, umbralDeFila } from "./construir";
import { mediasDe50y200 } from "./medias";
import { MINIMO_CIERRES_HISTORIA, VENTANA_DIAS_HISTORIA } from "./minimo-cierres";
import { esDiaReal, exigirSerie, type CierreDelDia } from "./tendencia";
import type { SenalConUmbralDe, SenalHistoria, SenalSinFilaDe, UmbralesSenales, ValorHistoria } from "./tipos";

type Decimal = Prisma.Decimal;

/** Las cuentas se hacen a 40 cifras (restas y razones exactas) y se redondean a 20 cifras significativas solo al escribir el porcentaje. */
const Decimal40 = Prisma.Decimal.clone({ precision: 40 });
/** Para cruzar dos razones sin dividir: el producto de dos números de hasta 41 cifras cabe en 80. */
const Decimal80 = Prisma.Decimal.clone({ precision: 80 });
const CIFRAS_PORCENTAJE = 20;
const DIA_MS = 86_400_000;

export interface EntradaHistoria {
  /** Los cierres de la especie, «día» ascendente y sin repetir; puede traer días de antes de la ventana (se ignoran). */
  readonly cierres: readonly CierreDelDia[];
  /** Hoy, «AAAA-MM-DD». Ningún cierre puede ser posterior. */
  readonly hoy: string;
  /** El precio de la orden: mayor que cero, a lo más 6 decimales. */
  readonly precio: Decimal;
  /** La fila de umbrales (la que sale de `leerUmbralesSenales`); null si no hay fila: SIN_DATO «SIN_UMBRALES». */
  readonly umbrales: UmbralesSenales | null;
}

function exigirEntrada(entrada: EntradaHistoria): void {
  exigirSerie(entrada.cierres, "Historia");
  if (typeof entrada.hoy !== "string" || !esDiaReal(entrada.hoy)) throw new RangeError("Historia: hoy debe ser un día «AAAA-MM-DD» que exista.");
  if (entrada.cierres.length > 0 && entrada.cierres[entrada.cierres.length - 1].dia > entrada.hoy) throw new RangeError("Historia: ningún cierre puede ser posterior a hoy.");
  const p = entrada.precio;
  if (!(p instanceof Prisma.Decimal) || !p.isFinite() || !p.gt(0)) throw new RangeError("Historia: el precio de la orden debe ser mayor que cero.");
  if (p.dp() > PRECIO_ESCALA || p.sd() > CIFRAS_ORDEN) throw new RangeError("Historia: el precio de la orden pasa los decimales o las cifras que se guardan.");
}

/** Los cierres de los últimos 365 días: (hoy−365, hoy], o sea hasta 364 días atrás. */
function enLaVentana(cierres: readonly CierreDelDia[], hoy: string): readonly CierreDelDia[] {
  const hoyMs = Date.parse(`${hoy}T00:00:00Z`);
  return cierres.filter((c) => (hoyMs - Date.parse(`${c.dia}T00:00:00Z`)) / DIA_MS < VENTANA_DIAS_HISTORIA);
}

/** El cierre más alto (o más bajo) de una serie ascendente; si se repite, el más reciente. */
const extremo = (cierres: readonly CierreDelDia[], vence: (a: Decimal, b: Decimal) => boolean): CierreDelDia => cierres.reduce((mejor, c) => (vence(c.precio, mejor.precio) ? c : mejor));

/** `parte / total × 100` a 40 cifras y escrito a 20 cifras significativas. Una parte negativa da un porcentaje negativo. */
const porcentaje = (parte: Decimal, total: Decimal): string => texto(new Decimal40(parte).mul(CIEN).div(total).toSignificantDigits(CIFRAS_PORCENTAJE));

export function senalHistoria(entrada: EntradaHistoria & { readonly umbrales: UmbralesSenales }): SenalConUmbralDe<"historia">;
export function senalHistoria(entrada: EntradaHistoria & { readonly umbrales: null }): SenalSinFilaDe<"historia">;
export function senalHistoria(entrada: EntradaHistoria): SenalHistoria;
export function senalHistoria(entrada: EntradaHistoria): SenalHistoria {
  // Primero la entrada (un defecto de quien llama lanza RangeError) y después GATE #3: sin fila, SIN_UMBRALES gana sobre la historia insuficiente.
  exigirEntrada(entrada);
  if (entrada.umbrales === null) return senalSinDato("historia", "SIN_UMBRALES", null);
  const deFila = umbralDeFila(entrada.umbrales, "historia");
  const cierres = enLaVentana(entrada.cierres, entrada.hoy);
  if (cierres.length < MINIMO_CIERRES_HISTORIA) return senalSinDato("historia", "HISTORIA_INSUFICIENTE", deFila.marca);

  const precio = new Decimal40(entrada.precio);
  const maximo = extremo(cierres, (a, b) => a.gte(b));
  const minimo = extremo(cierres, (a, b) => a.lte(b));
  // Distancias como razón (numerador / denominador), exactas: la resta de dos precios de a lo más 20 cifras cabe en 40.
  const sobreMaximo = { numerador: new Decimal40(maximo.precio).sub(precio), denominador: maximo.precio };
  const sobreMinimo = { numerador: precio.sub(minimo.precio), denominador: minimo.precio };
  // El extremo más cercano es el de menor distancia con signo; se cruza sin dividir (ambos denominadores > 0). Empate: el máximo.
  const cercaDelMaximo = new Decimal80(sobreMaximo.numerador).mul(sobreMinimo.denominador).lte(new Decimal80(sobreMinimo.numerador).mul(sobreMaximo.denominador));
  const cercano = cercaDelMaximo ? sobreMaximo : sobreMinimo;

  const { media50, media200 } = mediasDe50y200(cierres);
  const valor: ValorHistoria = {
    cierresEnVentana: cierres.length,
    maximo52: { precio: texto(maximo.precio), dia: maximo.dia },
    minimo52: { precio: texto(minimo.precio), dia: minimo.dia },
    media50: texto(media50),
    media200: texto(media200),
    distanciaMaximoPct: porcentaje(sobreMaximo.numerador, sobreMaximo.denominador),
    distanciaMinimoPct: porcentaje(sobreMinimo.numerador, sobreMinimo.denominador),
    distanciaMedia50Pct: porcentaje(precio.sub(media50), media50),
    distanciaMedia200Pct: porcentaje(precio.sub(media200), media200),
    extremoCercano: cercaDelMaximo ? "MAXIMO" : "MINIMO",
    distanciaCercanaPct: porcentaje(cercano.numerador, cercano.denominador),
    fueraDelRango: cercano.numerador.lt(0),
  };
  return senalConUmbral("historia", valor, deFila, cercano);
}
