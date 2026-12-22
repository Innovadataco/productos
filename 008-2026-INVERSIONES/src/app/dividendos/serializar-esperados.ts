/**
 * INV-SPEC-18 · F4 · De los esperados unidos a su decreto a la vista de /dividendos: todo en texto de Colombia, sin Decimal, Date ni bigint. Puro: sin base,
 * reloj ni red, y sin tocar nada de Yahoo. Los textos son los de src/esperados/textos.ts (aquí no se escribe ninguna frase).
 * - COP: bruto, retención y neto en pesos; la retención dice de dónde sale (aprendida del último pago, por defecto o por confirmar). Con la retención por
 *   confirmar el valor es el bruto y NUNCA se llama «neto».
 * - USD con TRM: en pesos, con la etiqueta de la TRM (provisional si no es la del día de pago). USD sin ninguna TRM: el bruto en dólares y «—» de neto.
 * - Lo vencido lo dice. Los descartes y lo por revisar van al aviso solo con su conteo. Un esperado no suma a ningún total.
 */
import { dolares, NOTA_USD_SIN_CONVERTIR } from "@/datos-oficiales/decretos/moneda";
import type { EsperadoLeido, EsperadoUnido, ResultadoUnion } from "@/esperados/unidos";
import * as T from "@/esperados/textos";
import { diaIso } from "@/esperados/trm";
import { cantidadEs } from "@/plan/edicion/formato";
import { fechaEnBogota } from "@/precios/horario";
import { fecha } from "../tablero/formato";

export interface EsperadoVista {
  readonly clave: string;
  readonly especie: string;
  readonly cuota: string;
  readonly fechaEx: string;
  readonly fechaPago: string;
  readonly acciones: string;
  /** En pesos; en dólares si es USD y no hay ninguna TRM. */
  readonly bruto: string | null;
  /** Solo si hay retención calculada. */
  readonly retencion: string | null;
  /** Lo que se espera recibir; con la retención por confirmar es el bruto. «—» si no hay valor en pesos. */
  readonly neto: string | null;
  readonly calculado: string;
  readonly etiquetas: readonly string[];
  readonly vencido: boolean;
}

export type SeccionEsperadosVista =
  | { readonly tipo: "OK"; readonly filas: readonly EsperadoVista[]; readonly aviso: string | null; readonly vacio: string | null }
  | { readonly tipo: "ERROR"; readonly texto: string };

type Unido = EsperadoUnido<EsperadoLeido>;

const dia = (d: Date): string => fecha(diaIso(d));
type Decimal = NonNullable<EsperadoLeido["brutoCop"]>;
const MILES = /\B(?=(\d{3})+(?!\d))/g;
const ESCALA = 2;
/** ROUND_HALF_UP de Decimal.js, como número: este módulo es solo texto y no importa el cliente de la base (lo exige esperados-vista.test.ts). */
const REDONDEO = 4;

/** El menos matemático U+2212 (el mismo que pinta `textoPesos` del simulador), no el guion «-». */
const MENOS = "\u2212";

/**
 * Todo importe en pesos de un esperado: «$ 1.234.567,00». Siempre dos decimales (HALF_UP, con Decimal y sin pasar por Number); miles con «.» y decimales con «,».
 * Un negativo lleva el signo delante del «$» y sin espacio: «−$ 1,50». Lo que redondea a cero (también «-0») sale sin signo: «$ 0,00».
 */
export function pesosFijos(valor: Decimal): string {
  const redondeado = valor.toDecimalPlaces(ESCALA, REDONDEO);
  const signo = redondeado.isNegative() && !redondeado.isZero() ? MENOS : "";
  const [entero, fraccion] = redondeado.abs().toFixed(ESCALA).split(".");
  return signo + "$ " + entero!.replace(MILES, ".") + "," + fraccion;
}

const montoEnPesos = (d: EsperadoLeido["brutoCop"]): string | null => (d === null ? null : pesosFijos(d));

/** Las acciones que cobran; si todavía pueden cambiar (la ex no ha llegado), lo dice. */
function textoAcciones(e: EsperadoLeido): string {
  const n = cantidadEs(e.cantidad);
  return e.cantidadFija ? n : `${n} · ${T.ACCIONES_PUEDEN_CAMBIAR}`;
}

/** Lo que dice la TRM usada: provisional (con su día o sin TRM) o convertida con la del día de pago. Solo en USD. */
function etiquetasDeTrm(e: EsperadoLeido): readonly string[] {
  if (e.monedaDecreto !== "USD") return [];
  if (e.provisional) return [e.trmDesde === null ? T.PROVISIONAL_SIN_TRM : T.etiquetaProvisional(e.trmDesde)];
  return e.trmDesde === null ? [] : [T.etiquetaConvertido(e.trmDesde)];
}

const NOTA_DE_RETENCION: Readonly<Record<EsperadoLeido["retencionOrigen"], string>> = {
  APRENDIDA: T.RETENCION_ESTIMADA_NOTA,
  POR_DEFECTO: T.RETENCION_POR_DEFECTO_NOTA,
  SIN_DATO: T.RETENCION_POR_CONFIRMAR,
};

/** La nota de retención. Sin valor en pesos (USD sin ninguna TRM) no hay descuento aplicado: ni «estimada» ni «por defecto»; solo «por confirmar» se queda. */
function notaDeRetencion(e: EsperadoLeido, sinConvertir: boolean): readonly string[] {
  if (sinConvertir && e.retencionOrigen !== "SIN_DATO") return [];
  return [NOTA_DE_RETENCION[e.retencionOrigen]];
}

/** Las etiquetas de la fila, sin repetir, en el orden: moneda y TRM, retención, vencido. Salen de los campos del esperado. */
function etiquetasDe(u: Unido): readonly string[] {
  const e = u.esperado;
  const sinConvertir = e.monedaDecreto === "USD" && e.brutoCop === null;
  const vencido = u.vencido ? [T.ETIQUETA_VENCIDO] : [];
  return [...new Set([...(sinConvertir ? [NOTA_USD_SIN_CONVERTIR] : []), ...etiquetasDeTrm(e), ...notaDeRetencion(e, sinConvertir), ...vencido])];
}

function bruto(e: EsperadoLeido): string | null {
  const enPesos = montoEnPesos(e.brutoCop);
  if (enPesos !== null || e.bruto === null) return enPesos;
  return dolares(e.bruto.toFixed());
}

/** La fila de UN esperado unido a su decreto: pura, y la única manera de armar una fila (la usan la sección de /dividendos y la hoja, cada una desde su unido). */
export function aFila(u: Unido, nemotecnicos: ReadonlyMap<string, string>): EsperadoVista {
  const e = u.esperado;
  return {
    clave: e.clave,
    especie: nemotecnicos.get(e.instrumentoId) ?? T.ESPECIE_SIN_NOMBRE,
    cuota: String(e.cuota),
    fechaEx: dia(e.fechaDerecho),
    fechaPago: dia(e.fechaPago),
    acciones: textoAcciones(e),
    bruto: bruto(e),
    retencion: montoEnPesos(e.retencionCop),
    neto: montoEnPesos(e.netoCop) ?? T.SIN_CIFRA,
    calculado: T.etiquetaCalculado(fechaEnBogota(e.calculadoEn)),
    etiquetas: etiquetasDe(u),
    vencido: u.vencido,
  };
}

/** El aviso: cuántos no se muestran por no coincidir con su decreto y cuántos están por revisar. Solo conteos; null si no hay nada que avisar. */
function avisoDe(r: ResultadoUnion<EsperadoLeido>): string | null {
  const partes = [
    ...(r.descartados.length > 0 ? [T.avisoDescartados(r.descartados.length)] : []),
    ...(r.porRevisar > 0 ? [T.avisoPorRevisar(r.porRevisar)] : []),
  ];
  return partes.length === 0 ? null : partes.join(" ");
}

/**
 * La sección de esperados de /dividendos. `hoy` no se usa: lo vencido ya lo dice la unión (fechaPago < hoy), que es la única que lo decide.
 */
export function aVistaEsperados(r: ResultadoUnion<EsperadoLeido>, nemotecnicos: ReadonlyMap<string, string>, _hoy: Date): SeccionEsperadosVista {
  const filas = r.unidos.map((u) => aFila(u, nemotecnicos));
  return { tipo: "OK", filas, aviso: avisoDe(r), vacio: filas.length === 0 ? T.ESPERADOS_VACIO : null };
}
