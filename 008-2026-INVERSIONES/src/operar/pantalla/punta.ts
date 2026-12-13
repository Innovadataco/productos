/**
 * S-PUNTA · el borde de la punta opcional del simulador: la compra y la venta de trii y, si la da, la hora, como los escribe el dueño («1.295»,
 * «1.305,5», «$ 995,0», «10:35»; con o sin «$», como lo muestra trii). Cada precio se lee con `precioOpcionalEs` (y por él con `leerMontoEs`, el normalizador
 * único de los campos de precio del formulario): sin otra regex delante. Número mayor que cero, hasta un millón y dos decimales (como el precio actual); la compra no mayor que la venta; la hora
 * «H:MM» o «HH:MM» de 00:00 a 23:59. Las tres vacías no son una punta (null); si está mal escrita no se rechaza el pedido: se IGNORA con su motivo y la
 * simulación sigue sin ella. Puro.
 */
import type { Prisma } from "@prisma/client";
import type { Punta } from "@/operar/decision/punta";
import { PRECIO_MAX, precioOpcionalEs } from "./precio-es";

/** El tope de cada precio de la punta: un millón de pesos (inclusive), como el precio actual. */
export const PUNTA_MAX = PRECIO_MAX;
const HORA = /^([01]?\d|2[0-3]):([0-5]\d)$/;
/** El tope crudo de largo de lo escrito en el campo de la hora (con sus espacios); no es el del número. */
const MAX_LARGO_HORA = 32;

export type MotivoPunta = "FALTA_UNA" | "NO_VALIDA" | "COMPRA_MAYOR_QUE_VENTA" | "HORA_NO_VALIDA";
export type LecturaPunta = { readonly estado: "OK"; readonly punta: Punta } | { readonly estado: "IGNORADA"; readonly motivo: MotivoPunta };

const ignorada = (motivo: MotivoPunta): LecturaPunta => ({ estado: "IGNORADA", motivo });
/** Vacío: la clave ausente (el pedido de siete claves) o un texto en blanco. */
const vacio = (v: unknown): boolean => v === undefined || (typeof v === "string" && v.trim() === "");

/** Un precio de la punta, con las tres reglas del precio opcional y el mismo normalizador que el resto de los campos de precio; null si no se lee. */
const precioDe = (v: unknown): Prisma.Decimal | null => precioOpcionalEs(v) ?? null;

/** «H:MM» a «HH:MM»; null si no es una hora. El tope crudo de largo va ANTES y el trim después: el espacio de los lados no cuenta contra la hora. */
function horaDe(v: unknown): string | null {
  if (typeof v !== "string" || v.length > MAX_LARGO_HORA) return null;
  const partes = HORA.exec(v.trim());
  return partes === null ? null : `${partes[1]!.padStart(2, "0")}:${partes[2]}`;
}

/** La punta que sirve del pedido: la leída; sin punta o con la punta ignorada, undefined. */
export const puntaLeida = (pedido: { readonly punta?: LecturaPunta | undefined }): Punta | undefined => (pedido.punta?.estado === "OK" ? pedido.punta.punta : undefined);

/** null si las tres están vacías (no hay punta); si no, la punta leída o ignorada con su motivo. */
export function leerPunta(compra: unknown, venta: unknown, hora: unknown): LecturaPunta | null {
  if (vacio(compra) && vacio(venta) && vacio(hora)) return null;
  if (vacio(compra) || vacio(venta)) return ignorada("FALTA_UNA");
  const c = precioDe(compra);
  const v = precioDe(venta);
  if (c === null || v === null) return ignorada("NO_VALIDA");
  if (c.gt(v)) return ignorada("COMPRA_MAYOR_QUE_VENTA");
  if (vacio(hora)) return { estado: "OK", punta: { compra: c, venta: v, hora: null } };
  const h = horaDe(hora);
  return h === null ? ignorada("HORA_NO_VALIDA") : { estado: "OK", punta: { compra: c, venta: v, hora: h } };
}
