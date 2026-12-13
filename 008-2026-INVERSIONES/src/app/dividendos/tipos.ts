/**
 * La vista de /dividendos: todo ya en texto (formato de Colombia) y en geometría de SVG, listo para pintar. Sin Decimal, Date ni BigInt: los
 * componentes son de servidor y solo pintan. Informa lo cobrado, lo decretado y lo que dice Yahoo.
 */
import type { GeometriaDial } from "@/dividendos/dial";

export type ClaveHorizonte = "6m" | "1a" | "2a";

export interface OpcionHorizonte {
  readonly clave: ClaveHorizonte;
  readonly texto: string;
  readonly href: string;
  readonly actual: boolean;
}

export interface TarjetaVista {
  readonly titulo: string;
  readonly valor: string;
  readonly nota: string;
}

export interface DialVista {
  readonly clave: string;
  readonly titulo: string;
  /** El valor real en %, con coma («0,45»): aunque el dial se llene, el texto dice el valor de verdad. */
  readonly valor: string;
  readonly aria: string;
  readonly geometria: GeometriaDial;
  readonly esPortafolio: boolean;
}

export interface FilaPagadoVista {
  readonly especie: string;
  readonly pagos: string;
  readonly ultimoPago: string;
  readonly neto: string;
  readonly rentabilidad: string;
}

export interface ChipVista {
  readonly texto: string;
  /** `ok`: cuadra; `med`: por verificar. */
  readonly tono: "ok" | "med";
}

export interface TarjetaYahooVista {
  readonly clave: string;
  readonly especie: string;
  readonly valor: string;
  readonly fecha: string;
  readonly tono: "ok" | "med" | "neutro";
  readonly chips: readonly ChipVista[];
  readonly notas: readonly string[];
}

export interface FilaYahooVista {
  readonly clave: string;
  readonly especie: string;
  readonly fecha: string;
  readonly valor: string;
  readonly chips: readonly ChipVista[];
  readonly notas: readonly string[];
}

/** Una barra en números planos del SVG (sin Decimal): el texto del total ya viene escrito. */
export interface BarraVista {
  readonly geometria: {
    readonly mes: string;
    readonly etiqueta: string;
    readonly etiquetaCorta: string;
    readonly x: number;
    readonly ancho: number;
    readonly centro: number;
    readonly yTotal: number;
    readonly segmentos: readonly { readonly serie: "lleno" | "rayado"; readonly y: number; readonly alto: number }[];
  };
  readonly totalTexto: string;
}

export interface FilaProyeccionVista {
  readonly clave: string;
  readonly mes: string;
  readonly especie: string;
  readonly bruto: string;
  readonly origen: "Decretado" | "Supuesto";
}

export interface ProyeccionVista {
  readonly clave: ClaveHorizonte;
  readonly periodo: string;
  readonly corte: string;
  readonly hasta: string;
  readonly total: string;
  readonly decretadoTexto: string;
  readonly supuestoTexto: string;
  readonly vacia: boolean;
  readonly ancho: number;
  readonly alto: number;
  readonly baseY: number;
  readonly barras: readonly BarraVista[];
  readonly aria: string;
  readonly filas: readonly FilaProyeccionVista[];
  readonly sinDecretoAnterior: string | null;
}

/** Un decreto en USD (DIV-USD): el valor ya viene con su unidad («US$ 0,20»), sin convertir. */
export interface FilaUsdVista {
  readonly clave: string;
  readonly especie: string;
  readonly cuota: string;
  readonly valor: string;
  readonly fechaEx: string;
  readonly fechaPago: string;
}

export interface BloqueUsdVista {
  readonly nota: string;
  readonly filas: readonly FilaUsdVista[];
}

export interface VistaDividendos {
  readonly corte: string;
  readonly netoAcumulado: TarjetaVista;
  readonly rentabilidad: TarjetaVista;
  readonly dials: { readonly nota: string; readonly items: readonly DialVista[]; readonly vacio: string | null };
  readonly pagado: { readonly filas: readonly FilaPagadoVista[]; readonly pie: FilaPagadoVista | null; readonly vacio: string | null };
  readonly yahoo: { readonly tarjetas: readonly TarjetaYahooVista[]; readonly filas: readonly FilaYahooVista[]; readonly vacio: string | null; readonly recortadas: string | null };
  readonly proyeccion: ProyeccionVista;
  /** Los decretos en USD, aparte (no entran a lo pagado, a los controles ni a la proyección, que son en pesos); null si no hay. */
  readonly enUsd: BloqueUsdVista | null;
  readonly selector: readonly OpcionHorizonte[];
  /** Avisos de lo leído (p. ej. se pasó un tope de filas): se dicen en la pantalla en vez de cortar en silencio. */
  readonly avisos: readonly string[];
}
