/**
 * La historia de la especie y su proyección, como texto del resultado práctico. Todo son datos medidos con los cierres
 * guardados: variaciones de precio de 1, 3 y 12 meses con su «desde», el rango de 12 meses con sus fechas y dónde queda
 * el precio límite, la volatilidad, el costo promedio y la ganancia o pérdida sin vender, y los percentiles de la
 * proyección (que dice «no es una predicción»). Sin historia suficiente, o con un evento, lo dice y no inventa cifras. Puro.
 */
import { Prisma } from "@prisma/client";
import { pctEs } from "@/operar/analisis/texto";
import type { DatosEspecie } from "@/operar/practico/especie";
import type { RangoAnual } from "@/operar/practico/rango";
import type { ProyeccionEspecie } from "@/operar/practico/tipos";
import { MINIMO_DIAS } from "@/proyecciones/metodo";
import { textoPesos } from "@/operar/simulador/textos";
import type { BloqueLineas } from "./tipos";
import { TEXTOS_PRACTICO as T, diaEs, pesosDe, pesosExactos, porcentajeConSigno } from "./textos";

const CIEN = new Prisma.Decimal(100);

const etiquetaMeses = (m: number): string => (m === 1 ? "1 mes" : `${m} meses`);

/** Hasta qué punto del camino entre el mínimo y el máximo (en fracción) el límite está «cerca del mínimo»; desde el otro, «cerca del máximo». */
export const CERCA_DEL_MINIMO = 0.25;
export const CERCA_DEL_MAXIMO = 0.75;

const PORCENTAJE = 100;

/** La posición se redondea UNA vez y la palabra se elige con ese número: la cifra que se ve y la palabra no se contradicen en 25 % y 75 %. */
function dondeQueda(posicion: number): string {
  const entero = Math.round(posicion * PORCENTAJE);
  const palabras = entero <= CERCA_DEL_MINIMO * PORCENTAJE ? "cerca del mínimo del año" : entero >= CERCA_DEL_MAXIMO * PORCENTAJE ? "cerca del máximo del año" : "a mitad de camino";
  return `su precio límite está ${palabras} (${entero} % del camino entre el mínimo y el máximo)`;
}

function lineaRango(r: RangoAnual): string {
  const base = `Mínimo de 12 meses: ${pesosDe(r.minimo.precio)} (el ${diaEs(r.minimo.dia)}) · máximo: ${pesosDe(r.maximo.precio)} (el ${diaEs(r.maximo.dia)})`;
  if (r.lado === "POR_DEBAJO") return `${base} · su precio límite está por debajo del mínimo de 12 meses`;
  if (r.lado === "POR_ENCIMA") return `${base} · su precio límite está por encima del máximo de 12 meses`;
  return r.posicion === null ? `${base} · el mínimo y el máximo son iguales` : `${base} · ${dondeQueda(r.posicion)}`;
}

/** Cada ventana como «3 meses: −4,00 % (desde el 25-dic-2026)», sin recalcular: es la del análisis. */
function lineasVentanas(d: Extract<DatosEspecie, { readonly hasta: string }>): string[] {
  return d.ventanas.map((v) =>
    v.variacion === null || v.desde === null
      ? `${etiquetaMeses(v.meses)}: ${T.HISTORIA_NO_ALCANZA}`
      : `${etiquetaMeses(v.meses)}: ${porcentajeConSigno(new Prisma.Decimal(v.variacion).mul(CIEN))} (desde el ${diaEs(v.desde)})`,
  );
}

/** `referencia`: con qué precio se midió la ganancia o pérdida sin vender («con el cierre del …»); null si no hay: entonces la línea no la trae. */
function lineasConHistoria(d: Extract<DatosEspecie, { readonly hasta: string }>, referencia: string | null): string[] {
  return [
    ...lineasVentanas(d),
    ...(d.estado === "CON_EVENTO" ? [T.HISTORIA_CON_EVENTO] : d.rango === null ? [] : [lineaRango(d.rango)]),
    d.volatilidadAnual === null ? T.VOLATILIDAD_SIN_DATO : `Qué tanto se mueve el precio: según su historia de precios, en un año suele variar alrededor de ${pctEs(d.volatilidadAnual)} arriba o abajo`,
    d.costoPromedio === null
      ? T.COSTO_SIN_DATO
      : `${T.COSTO_PROMEDIO}: ${textoPesos(d.costoPromedio)}${d.sinVenderPct === null || referencia === null ? "" : ` · ganancia o pérdida sin vender: ${porcentajeConSigno(d.sinVenderPct)}, ${referencia}`}`,
    ...(d.hueco === null ? [] : [`Hay un hueco de ${d.hueco.dias} días sin cierres entre el ${diaEs(d.hueco.desde)} y el ${diaEs(d.hueco.hasta)}.`]),
  ];
}

export function bloqueHistoria(nombre: string, d: DatosEspecie | null, referencia: string | null): BloqueLineas {
  const base = `${nombre} en su historia (precio`;
  if (d === null) return { titulo: `${base})`, lineas: [T.NO_SE_PUDO] };
  if (d.estado === "SIN_CIERRES") return { titulo: `${base})`, lineas: [T.SIN_CIERRES] };
  if (d.estado === "HISTORIA_CORTA") {
    return { titulo: `${base})`, lineas: [`Historia corta: ${d.dias} días con cierre; hacen falta ${MINIMO_DIAS} para calcular cambios, mínimo, máximo y movimiento del precio.`] };
  }
  return { titulo: `${base}, al ${diaEs(d.hasta)})`, lineas: lineasConHistoria(d, referencia) };
}

/** `precioEscrito`: el de trii Pro del dueño; el texto dice que se arrancó de él solo si es la referencia que de verdad usó la proyección. */
export function bloqueProyeccion(nombre: string, p: ProyeccionEspecie | null, precioEscrito: number | null, origenEscrito = "el precio de trii Pro que escribió"): BloqueLineas {
  const titulo = `Proyección de ${nombre} (no es una predicción)`;
  if (p === null) return { titulo, lineas: [T.NO_SE_PUDO] };
  if (p.estado === "SIN_CIERRES") return { titulo, lineas: [T.SIN_CIERRES_PROYECCION] };
  if (p.estado === "HISTORIA_CORTA") return { titulo, lineas: [`No se calcula: hacen falta ${MINIMO_DIAS} días con cierre y hay ${p.dias}.`] };
  const origen = precioEscrito !== null && precioEscrito === p.referencia ? origenEscrito : "su último cierre";
  return {
    titulo,
    lineas: [
      ...p.puntos.map((x) => `A ${x.mes} meses: en 9 de cada 10 escenarios simulados el precio queda entre ${pesosDe(x.p5)} y ${pesosDe(x.p95)}; la mitad queda por debajo de ${pesosDe(x.p50)}`),
      `Escenarios simulados con la historia de precios de la acción, desde ${pesosExactos(p.referencia)} (${origen}). No es una predicción; no cuentan los dividendos.`,
    ],
  };
}
