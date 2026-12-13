/**
 * Lo que la gráfica de tiempo saca de `lineas`, `verticales` y `corte` para pintarlos: dónde cae cada línea de nivel frente a
 * lo que se ve, la x de cada vertical dentro de la ventana y la x del corte. Se separa de GraficaTiempo para que ninguna
 * función pase de 50 líneas; no cambia lo que se pinta (prueba de caracterización: tests/unit/graficas/__caracterizacion__).
 */
import { useMemo } from "react";
import type { Escalas } from "./geometria";
import { clasificarNiveles, ubicarVerticales, type NivelClasificado, type VerticalUbicada } from "./marcas";
import type { LineaNivel, PropsGraficaTiempo, Ventana } from "./tipos";

export interface MarcasYNiveles {
  /** Todas las líneas de nivel con su sitio (dentro, arriba o abajo); los rótulos las leen. */
  readonly clasificados: readonly NivelClasificado[];
  /** Solo las que caen dentro de lo que se ve: las que se dibujan. */
  readonly niveles: readonly LineaNivel[];
  /** Las verticales de la ventana con su x en la escala. */
  readonly verticales: readonly (VerticalUbicada & { readonly x: number })[];
  /** El corte («Hoy») con su x, o null si no hay o su índice no existe. */
  readonly corte: { readonly nombre: string; readonly x: number } | null;
}

export function useMarcasYNiveles(p: PropsGraficaTiempo, objetivo: readonly number[], v: Ventana, xs: readonly number[], e: Escalas): MarcasYNiveles {
  const [y0, y1] = [objetivo[2]!, objetivo[3]!];
  const clasificados = useMemo(() => clasificarNiveles(p.lineas, y0, y1), [p.lineas, y0, y1]);
  const ubicadas = useMemo(() => ubicarVerticales(p.dias, p.verticales), [p.dias, p.verticales]);
  const niveles = clasificados.filter((n) => n.sitio === "dentro").map((n) => n.linea);
  const verticales = ubicadas.filter((u) => u.indice >= v.desde && u.indice <= v.hasta).map((u) => ({ ...u, x: e.x.a(xs[u.indice]!) }));
  const corte = p.corte && xs[p.corte.indice] !== undefined ? { nombre: p.corte.nombre, x: e.x.a(xs[p.corte.indice]!) } : null;
  return { clasificados, niveles, verticales, corte };
}
