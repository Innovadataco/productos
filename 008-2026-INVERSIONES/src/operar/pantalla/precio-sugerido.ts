/**
 * El precio que prellena «Precio por acción» en el simulador de /operar, SIN fuentes nuevas, por prioridad:
 *  1) el de trii que el usuario escribió en «Precio actual» (si se lee como precio, con o sin «$», por `precioOpcionalEs`, el mismo que el pedido);
 *  2) si no, el de Yahoo del día;
 *  3) si no, el último cierre guardado;
 * sin ninguno, nada. Con el valor, la línea de ayuda del campo con su fuente: «Último precio: Yahoo, 14:32». Puro: todo entra por parámetro.
 */
import { precioOpcionalEs } from "./precio-es";
import type { YahooVista } from "./precio-yahoo";

export interface CierreSugerido {
  readonly precio: string;
  readonly fecha: string | null;
}

/** De dónde sale el último precio que conoce el sistema; el aviso del ±20 % la cita. */
export type FuentePrecio = "trii" | "yahoo" | "cierre";

export interface PrecioSugerido {
  readonly valor: string;
  readonly fuente: FuentePrecio;
  readonly linea: string;
  /** Lo que el aviso del ±20 % suma al citar la fuente: «dato viejo» (Yahoo viejo) o la fecha del cierre, tal como la dice la línea. Sin él, nada. */
  readonly calificador?: string;
}

const PREFIJO = "Último precio:";
const DATO_VIEJO = "dato viejo";

/** Un precio que el pedido aceptaría: el mismo `precioOpcionalEs` del campo «Precio actual» (mayor que cero, hasta dos decimales y hasta un millón, con o sin «$»). */
const esPrecio = (texto: string): boolean => (precioOpcionalEs(texto) ?? null) !== null;

export function precioSugerido({ escritoActual, yahoo, cierre }: {
  readonly escritoActual: string | null;
  readonly yahoo?: Pick<YahooVista, "precio" | "hora" | "viejo"> | null | undefined;
  readonly cierre?: CierreSugerido | null | undefined;
}): PrecioSugerido | null {
  const trii = escritoActual?.trim() ?? "";
  // Se decide con el texto CRUDO, el mismo que el pedido envía como precioActual (el servidor mide su largo antes de recortar); el valor prellenado va recortado.
  if (trii !== "" && esPrecio(escritoActual ?? "")) return { valor: trii, fuente: "trii", linea: `${PREFIJO} trii Pro` };
  if (yahoo !== null && yahoo !== undefined) {
    const hora = yahoo.hora === undefined ? "" : `, ${yahoo.hora}`;
    const viejo = yahoo.viejo === true;
    return { valor: yahoo.precio, fuente: "yahoo", linea: `${PREFIJO} Yahoo${hora}${viejo ? ` (${DATO_VIEJO})` : ""}`, ...(viejo ? { calificador: DATO_VIEJO } : {}) };
  }
  if (cierre !== null && cierre !== undefined) {
    return cierre.fecha === null
      ? { valor: cierre.precio, fuente: "cierre", linea: `${PREFIJO} último cierre` }
      : { valor: cierre.precio, fuente: "cierre", linea: `${PREFIJO} cierre del ${cierre.fecha}`, calificador: cierre.fecha };
  }
  return null;
}
