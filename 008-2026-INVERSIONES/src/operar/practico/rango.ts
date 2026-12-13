/**
 * El rango de precios de una especie en sus últimos 12 meses y los huecos de su historia, para el resultado práctico de
 * /operar. Datos medidos con los cierres guardados (sin ajustar): quien los muestra avisa si hay un evento que los
 * distorsiona. Puro: sin base, sin red y sin reloj.
 */
import type { Cierre, Dia } from "@/proyecciones/tipos";

export interface PuntoRango {
  readonly precio: number;
  readonly dia: Dia;
}

export interface RangoAnual {
  readonly minimo: PuntoRango;
  readonly maximo: PuntoRango;
  /** Dónde queda el límite entre el mínimo (0) y el máximo (1), acotado; null si el mínimo y el máximo son iguales. */
  readonly posicion: number | null;
  readonly lado: "DENTRO" | "POR_DEBAJO" | "POR_ENCIMA";
}

export interface Hueco {
  readonly dias: number;
  readonly desde: Dia;
  readonly hasta: Dia;
}

const DIA_MS = 86_400_000;
const diaDe = (c: Cierre): Dia => c.dia.toISOString().slice(0, 10);

/** El mínimo (su primer día) y el máximo (su último día) de los cierres desde `desde` (inclusive); null sin cierres. */
export function rangoDeDoceMeses(cierres: readonly Cierre[], desde: Dia, limite: number): RangoAnual | null {
  const ventana = cierres.filter((c) => diaDe(c) >= desde);
  if (ventana.length === 0) return null;
  let min = ventana[0]!;
  let max = ventana[0]!;
  for (const c of ventana) {
    if (c.precio < min.precio) min = c;
    if (c.precio >= max.precio) max = c;
  }
  const ancho = max.precio - min.precio;
  const lado = limite < min.precio ? "POR_DEBAJO" : limite > max.precio ? "POR_ENCIMA" : "DENTRO";
  const posicion = ancho === 0 ? null : Math.min(1, Math.max(0, (limite - min.precio) / ancho));
  return { minimo: { precio: min.precio, dia: diaDe(min) }, maximo: { precio: max.precio, dia: diaDe(max) }, posicion, lado };
}

/** El mayor salto entre dos cierres seguidos desde `desde`, si pasa de `tope` días calendario; null si no. */
export function mayorHueco(cierres: readonly Cierre[], desde: Dia, tope: number): Hueco | null {
  const ventana = cierres.filter((c) => diaDe(c) >= desde);
  let mayor: Hueco | null = null;
  for (let i = 1; i < ventana.length; i += 1) {
    const dias = Math.round((ventana[i]!.dia.getTime() - ventana[i - 1]!.dia.getTime()) / DIA_MS);
    if (dias > tope && (mayor === null || dias > mayor.dias)) mayor = { dias, desde: diaDe(ventana[i - 1]!), hasta: diaDe(ventana[i]!) };
  }
  return mayor;
}
