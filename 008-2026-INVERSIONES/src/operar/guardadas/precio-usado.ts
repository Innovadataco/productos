/**
 * D-038 · el precio USADO de la simulación guardada: de dónde salió el precio con que de verdad se calculó, con sus horas, verificado
 * en el servidor. Solo lectura, por la conexión que reciba (dentro de la foto de la transacción) y NUNCA pide Yahoo a la red: el precio
 * fresco quedó fuera.
 * - Campo vacío: el último cierre YA leído (precio, fecha y traidoEn de la base) o SIN_CIERRE.
 * - Con precio y sin puntero: «escrito (trii)».
 * - Con precio y con puntero (`instanteYahoo`): se busca la barra o el negocio en la base. Si el precio vigente o el original, redondeado
 *   como el campo (dos decimales, `precio-yahoo.ts`), es el escrito, es de YAHOO con su origen y sus horas DE LA BASE (aunque sea vieja o
 *   de otro día: es la foto que trajo la página). Si no coincide o no aparece, es «escrito (trii)» con el aviso, y la simulación NO falla.
 * El puntero nunca lanza: un valor que no es un minuto exacto es «no encontrado». Los errores de la base sí suben (no se tragan).
 */
import { Prisma, type PrismaClient } from "@prisma/client";
import { leerBarraYahoo, type BarraYahooLeida } from "@/precios/intradia/vigente";
import type { AvisoYahoo, PrecioUsado } from "./tipos";

/** El último cierre ya leído de la especie (leer.ts), con su fecha: lo único que hace falta para decir «último cierre». */
export interface CierreUsado {
  readonly precio: Prisma.Decimal;
  readonly fecha: Date;
  readonly traidoEn?: Date | undefined;
}

export interface EntradaPrecioUsado {
  readonly instrumentoId: string;
  /** El precio de trii Pro que escribió (texto normalizado); null si dejó el campo vacío. */
  readonly precioActual: string | null;
  /** El instante (ISO, al minuto) de la barra de Yahoo que prellenó el campo; null si no hubo. */
  readonly instanteYahoo: string | null;
  readonly cierre: CierreUsado | null;
}

const DECIMALES_CAMPO = 2;
const dia = (d: Date): string => d.toISOString().slice(0, 10);

const SIN_PUNTERO = { instanteBarra: null, fechaCierre: null, traidoEn: null, origenYahoo: null } as const;
const escrito = (precio: string, avisoYahoo: AvisoYahoo | null): PrecioUsado => ({ fuente: "ESCRITO_TRII", precio, ...SIN_PUNTERO, avisoYahoo });

function decimalDe(texto: string): Prisma.Decimal | null {
  try {
    const d = new Prisma.Decimal(texto);
    return d.isFinite() ? d : null;
  } catch {
    return null;
  }
}

/** Como el campo: el precio de la base a dos decimales (mitad hacia arriba) es el escrito. Mira el vigente y el original. */
function coincide(punto: BarraYahooLeida, escritoDecimal: Prisma.Decimal): boolean {
  return [punto.precioVigente, punto.precioOriginal].some((p) => p.toDecimalPlaces(DECIMALES_CAMPO, Prisma.Decimal.ROUND_HALF_UP).equals(escritoDecimal));
}

function ultimoCierre(cierre: CierreUsado | null): PrecioUsado {
  if (cierre === null) return { fuente: "SIN_CIERRE", precio: null, ...SIN_PUNTERO, avisoYahoo: null };
  return { fuente: "ULTIMO_CIERRE", precio: cierre.precio.toFixed(), instanteBarra: null, fechaCierre: dia(cierre.fecha), traidoEn: cierre.traidoEn?.toISOString() ?? null, origenYahoo: null, avisoYahoo: null };
}

export async function resolverPrecioUsado(lector: Pick<PrismaClient, "$queryRaw">, e: EntradaPrecioUsado): Promise<PrecioUsado> {
  if (e.precioActual === null) return ultimoCierre(e.cierre);
  if (e.instanteYahoo === null) return escrito(e.precioActual, null);
  const instante = new Date(e.instanteYahoo);
  const punto = await leerBarraYahoo(lector, e.instrumentoId, instante);
  if (punto === null) return escrito(e.precioActual, "YAHOO_NO_ENCONTRADO");
  const decimal = decimalDe(e.precioActual);
  if (decimal === null || !coincide(punto, decimal)) return escrito(e.precioActual, "YAHOO_NO_COINCIDE");
  return { fuente: "YAHOO", precio: e.precioActual, instanteBarra: punto.instante.toISOString(), fechaCierre: null, traidoEn: punto.traidoEn.toISOString(), origenYahoo: punto.origenYahoo, avisoYahoo: null };
}
