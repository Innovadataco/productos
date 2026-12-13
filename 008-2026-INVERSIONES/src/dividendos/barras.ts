/**
 * Geometría de la gráfica de barras de la proyección (SVG): una barra por mes con algún pago, con el decretado (relleno liso, `lleno`) abajo y el
 * supuesto (rayado) apilado encima. Escala común a todas las barras. El lienzo es el del mockup aprobado (360 × 182, línea base en 150) y se
 * ensancha cuando hay muchos meses para que no se encimen. Puro; el SVG lo escribe el componente. Los totales son Decimal exacto: la altura sale
 * del cociente Decimal y solo al final se vuelve número para el dibujo.
 */
import { Prisma } from "@prisma/client";
import type { MesProyectado } from "./proyeccion";
import type { Decimal } from "./tipos";

export type SerieBarra = "lleno" | "rayado";

const ANCHO_MINIMO = 360;
const ALTO = 182;
const BASE_Y = 150;
const MARGEN_LADO = 15;
const ESPACIO_POR_BARRA = 52;
const ANCHO_BARRA_MAXIMO = 46;
const SEPARACION_MINIMA = 8;
const ALTURA_MAXIMA = 114;
const SEPARACION_TOTAL = 6;
const DECIMALES_SVG = 1;
const NOMBRES_MES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"] as const;

export interface SegmentoBarra {
  readonly serie: SerieBarra;
  readonly y: number;
  readonly alto: number;
  readonly valor: Decimal;
}

export interface BarraGeometria {
  readonly mes: string;
  /** «jul-2027». */
  readonly etiqueta: string;
  /** «jul-27», para cuando el espacio es poco. */
  readonly etiquetaCorta: string;
  readonly x: number;
  readonly ancho: number;
  readonly centro: number;
  readonly total: Decimal;
  /** Dónde va el texto del total: encima de la barra. */
  readonly yTotal: number;
  /** De abajo hacia arriba: primero el lleno (decretado), luego el rayado (supuesto); los de cero no están. */
  readonly segmentos: SegmentoBarra[];
}

export interface GeometriaBarras {
  readonly ancho: number;
  readonly alto: number;
  readonly baseY: number;
  readonly barras: BarraGeometria[];
}

const redondear = (x: number): number => Number(x.toFixed(DECIMALES_SVG));

/** «2027-07» → «jul-2027». RangeError si no es un mes. */
export function etiquetaMes(mes: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(mes);
  const nombre = m ? NOMBRES_MES[Number(m[2]) - 1] : undefined;
  if (!m || nombre === undefined) throw new RangeError(`Mes inválido: «${mes}».`);
  return `${nombre}-${m[1]}`;
}

export function geometriaBarras(porMes: readonly MesProyectado[]): GeometriaBarras {
  const ancho = Math.max(ANCHO_MINIMO, 2 * MARGEN_LADO + porMes.length * ESPACIO_POR_BARRA);
  const espacio = porMes.length === 0 ? 0 : (ancho - 2 * MARGEN_LADO) / porMes.length;
  const anchoBarra = Math.min(ANCHO_BARRA_MAXIMO, espacio - SEPARACION_MINIMA);
  const mayor = porMes.reduce((m, x) => (x.decretadoBruto.add(x.supuestoBruto).gt(m) ? x.decretadoBruto.add(x.supuestoBruto) : m), new Prisma.Decimal(0));
  const altura = (valor: Decimal): number => (mayor.gt(0) ? redondear(valor.div(mayor).mul(ALTURA_MAXIMA).toNumber()) : 0);
  const barras = porMes.map((x, i): BarraGeometria => {
    const centro = redondear(MARGEN_LADO + espacio * i + espacio / 2);
    const piezas = ([["lleno", x.decretadoBruto], ["rayado", x.supuestoBruto]] as const).filter(([, v]) => v.gt(0));
    let tope = BASE_Y;
    const segmentos = piezas.map(([serie, valor]): SegmentoBarra => {
      const alto = altura(valor);
      tope = redondear(tope - alto);
      return { serie, y: tope, alto, valor };
    });
    return {
      mes: x.mes,
      etiqueta: etiquetaMes(x.mes),
      etiquetaCorta: `${etiquetaMes(x.mes).slice(0, 4)}${x.mes.slice(2, 4)}`,
      x: redondear(centro - anchoBarra / 2),
      ancho: anchoBarra,
      centro,
      total: x.decretadoBruto.add(x.supuestoBruto),
      yTotal: redondear(tope - SEPARACION_TOTAL),
      segmentos,
    };
  });
  return { ancho, alto: ALTO, baseY: BASE_Y, barras };
}
