/**
 * Los textos fijos y los formatos del resultado práctico de /operar, en un solo lugar y bajo el candado de lenguaje
 * (tests/unit/operar/practico/lenguaje.candado.test.ts). Dicen datos o hechos calculados; nunca juzgan la operación ni
 * indican qué hacer. Puro.
 */
import { Prisma } from "@prisma/client";
import { porcentajeEs } from "@/operar/analisis/texto";
import { textoPesos, textoPesosRedondos } from "@/operar/simulador/textos";
import { fecha } from "../../tablero/formato";

type Decimal = Prisma.Decimal;

export const TEXTOS_PRACTICO = {
  NO_SE_PUDO: "No se pudo calcular en esta simulación.",
  TITULO_DATOS: "Datos al día",
  TITULO_FUENTES: "Fuentes de los datos",
  TITULO_RESUMEN: "Resumen",
  TITULO_MIRAR: "Dónde mirar",
  TITULO_RIESGO: "Qué tanto se mueve su portafolio",
  TITULO_LIMITE: "Su precio límite",
  TITULO_SENSIBILIDAD: "A otros precios, con su comisión real",
  TICK_FILAS_REPETIDAS: "Con este salto de precio, los porcentajes que caen en el mismo precio se muestran una sola vez.",
  NOTA_PORCENTAJES: "Cada porcentaje es el del precio mostrado: los precios van al salto de precio más cercano.",
  SIN_CIERRE: "La especie no tiene un cierre guardado",
  CAJA_AV: "Caja: certificada al",
  CAJA_ESCRITA: "Caja: su saldo (no se guarda)",
  CAJA_SIN_CERTIFICACION: "Caja: sin certificación, se toma 0",
  SIN_COMISION_RESUMEN: "sin comisión: no hay tarifa ni historia para estimarla",
  SIN_TARIFA: "Sin tarifa ni historia de órdenes: no se estima la comisión",
  SIN_PLAN: "Sin plan vigente",
  RIESGO_SIN_HISTORIA: "No se calcula: falta historia de precios.",
  LIMITE_SIN_BASE: "Sin cierre guardado: no hay con qué comparar el precio límite.",
  HISTORIA_NO_ALCANZA: "la historia no alcanza",
  HISTORIA_CON_EVENTO: "No se muestran el mínimo ni el máximo del año: una escisión o un salto de precio distorsiona los cierres guardados.",
  VOLATILIDAD_SIN_DATO: "Qué tanto se mueve el precio: no se calcula con su historia",
  /** El costo promedio del simulador va CON la comisión de compra (cuadra con «Costo de los lotes (con comisión de compra)» de la decisión). */
  COSTO_PROMEDIO: "Costo promedio (con comisión de compra)",
  COSTO_SIN_DATO: "Costo promedio: sin costo registrado",
  SIN_CIERRES: "La especie no tiene cierres guardados.",
  RIESGO_CASI_IGUAL: "Casi igual",
  RIESGO_UN_POCO_MAS: "Un poco más",
  RIESGO_UN_POCO_MENOS: "Un poco menos",
  RIESGO_BASTANTE_MAS: "Bastante más",
  RIESGO_BASTANTE_MENOS: "Bastante menos",
  SIN_CIERRES_PROYECCION: "No se calcula: la especie no tiene cierres guardados.",
  NO_CALCULADO: "no se calcula",
  SIN_ESTIMAR: "sin estimar",
  SIN_DATO: "—",
  /** Aviso del motor que trata de la acción misma: la especie operada no tiene cierre. */
  sinCierreDeLaAccion: (nombre: string): string => `Sin cierre guardado de ${nombre}: no se calcula su valor.`,
} as const;

const MENOS = "−";
const MAS = "+";
const DECIMALES_PCT = 2;
const CIEN = new Prisma.Decimal(100);
const HORA_Y_DIA = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})$/;

/** Un porcentaje (ya en %) con signo y dos decimales: «+1,16 %», «−7,73 %», «0,00 %». */
export function porcentajeConSigno(pct: Decimal): string {
  const r = pct.toDecimalPlaces(DECIMALES_PCT, Prisma.Decimal.ROUND_HALF_UP);
  const signo = r.isZero() ? "" : r.isNeg() ? MENOS : MAS;
  return `${signo}${porcentajeEs(r.abs().toFixed(DECIMALES_PCT))} %`;
}

/** La variación de `valor` frente a `base`, con signo; null si la base no es positiva. */
export const variacionFrente = (base: Decimal, valor: Decimal): string | null => (base.gt(0) ? porcentajeConSigno(valor.sub(base).div(base).mul(CIEN)) : null);

const PESOS_ENTEROS_DESDE = 100;

/**
 * Un precio del motor (percentil o cierre): en pesos enteros desde $ 100, que es como se lee un precio; por debajo, con sus centavos, que ahí
 * sí dicen algo. No se usa para el límite ni el precio de trii Pro, que se muestran como se escribieron.
 */
export const pesosDe = (x: number): string => {
  const d = new Prisma.Decimal(x);
  return d.abs().gte(PESOS_ENTEROS_DESDE) ? textoPesosRedondos(d) : textoPesos(d);
};
/** Pesos con hasta 2 decimales a partir de un número del motor (el precio de referencia de la proyección). */
export const pesosExactos = (x: number): string => textoPesos(new Prisma.Decimal(x));

/** «25-mar-2027» de un día `AAAA-MM-DD`. */
export const diaEs = (dia: string): string => fecha(dia);
export const diaDeFecha = (d: Date): string => d.toISOString().slice(0, 10);

/** De «2027-03-25 17:05» (hora de Colombia) a «25-mar-2027 a las 17:05»; si no tiene esa forma, null. */
export function horaEs(instante: string): { readonly dia: string; readonly hora: string } | null {
  const m = HORA_Y_DIA.exec(instante);
  return m === null ? null : { dia: fecha(m[1]!), hora: m[2]! };
}
