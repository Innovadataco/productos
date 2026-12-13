/**
 * La serie de cierres de la hoja de vida de la acción (HOJA-G). Puro y sin base: recibe los arreglos de días y cierres de
 * UNA especie (una sola lectura, ver plan H1), sus órdenes y sus fechas ex, y entrega
 *   - la serie ordenada y sin días repetidos,
 *   - los rangos 1M · 3M · 6M · 1A · Todo como ventanas (índice de la primera rueda) sobre esa misma serie: el cambio de
 *     rango se recorta en el cliente, sin volver a pedir nada,
 *   - cada hecho (compra, venta, dividendo SOLO en su fecha ex, nunca el pago) con la rueda donde cae: la de su día o, si no hubo rueda, la
 *     siguiente; uno antes de la primera rueda o después de la última queda `fuera` y va solo a la tabla.
 * Una fecha ex FUTURA (después de `hoy`, o del último cierre si no se da) todavía no es un hecho: se filtra aquí y no llega a la
 * gráfica ni a su tabla. Una orden posterior al último cierre sí lo es (ya ocurrió): queda `fuera` y va solo a la tabla.
 * La escisión no es un hecho con marca: va aparte (`escisiones`), como una línea vertical con su palabra.
 * Nada de esto lanza dentro del render: una fila mala (fecha que no existe, un lado desconocido, dias y valores de distinto
 * largo) se descarta y se cuenta en `descartadas`, para que la pantalla lo rotule.
 * Los rangos y la resta de meses son los del tablero (src/tablero/rangos.ts, sin Prisma: este módulo llega al navegador).
 * Esta forma de entrada es local a la gráfica; los tipos de la hoja (src/operar/hoja/tipos.ts) son de otra rebanada.
 */
import { indiceDeRueda } from "@/app/_graficas/marcas";
import { RANGOS, restarMeses, type ClaveRango } from "@/tablero/rangos";
import { diaIso } from "./dia";

/** Los mismos rangos del tablero; el último, «Todo», es desde el primer cierre. */
export const RANGOS_HOJA = RANGOS;
export type { ClaveRango };

const DIA_ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Cierres de la especie: un valor por día (`dias[i]` ↔ `valores[i]`). */
export interface CierresHoja { readonly dias: readonly string[]; readonly valores: readonly number[] }
export interface OrdenHoja {
  readonly id: string;
  readonly fecha: string;
  readonly lado: "COMPRA" | "VENTA";
  readonly cantidad: number;
  readonly precio: number;
  /** El resultado de la venta; null en una compra. */
  readonly resultado: number | null;
}
/** Un dividendo en su fecha ex: el valor por acción y, si se sabe, lo recibido. */
export interface FechaExHoja { readonly id: string; readonly fecha: string; readonly valor: number; readonly resultado: number | null }

/** Una escisión (evento corporativo) en su fecha. */
export interface EscisionHoja { readonly id: string; readonly fecha: string }

export interface EntradaSerieHoja {
  readonly cierres: CierresHoja;
  readonly ordenes: readonly OrdenHoja[];
  readonly fechasEx: readonly FechaExHoja[];
  /** Opcional: sin ellas, la serie sale como siempre. */
  readonly escisiones?: readonly EscisionHoja[];
  /** Opcional: el día de hoy (AAAA-MM-DD). Una fecha ex posterior no es un hecho todavía. Sin él, rige el último cierre. */
  readonly hoy?: string;
}

export interface RangoHoja {
  readonly clave: ClaveRango;
  /** Índice de la primera rueda del rango; la última es siempre la de la serie. */
  readonly inicio: number;
  readonly desde: string;
  /** ¿La historia alcanza toda la ventana pedida? (Todo, siempre.) */
  readonly cubre: boolean;
}

export type TipoHecho = "compra" | "venta" | "dividendo";
export interface HechoHoja {
  /** Único entre órdenes y fechas ex: «orden:<id>» o «ex:<id>». */
  readonly id: string;
  readonly tipo: TipoHecho;
  /** La fecha REAL del hecho. */
  readonly fecha: string;
  /** null en un dividendo. */
  readonly cantidad: number | null;
  /** El de la orden, o el valor por acción del dividendo. */
  readonly precio: number;
  readonly resultado: number | null;
  /** La rueda donde cae (índice y día); null si queda fuera de la serie. */
  readonly indice: number | null;
  readonly rueda: string | null;
  readonly fuera: boolean;
}

export interface EscisionUbicada {
  readonly id: string;
  readonly fecha: string;
  readonly indice: number | null;
  readonly rueda: string | null;
  readonly fuera: boolean;
}

export interface SerieHoja {
  /** Cuántas filas de la entrada se descartaron por no ser válidas (cierres, órdenes, fechas ex y escisiones). */
  readonly descartadas: number;
  readonly dias: readonly string[];
  readonly valores: readonly (number | null)[];
  readonly primerDia: string | null;
  /** Índice de la última rueda (-1 si no hay cierres). */
  readonly ultimo: number;
  readonly rangos: readonly RangoHoja[];
  readonly hechos: readonly HechoHoja[];
  readonly escisiones: readonly EscisionUbicada[];
}

const ORDEN_DEL_DIA: Readonly<Record<TipoHecho, number>> = { compra: 0, venta: 1, dividendo: 2 };

const aFecha = (dia: string): Date => {
  const m = DIA_ISO.exec(dia)!;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
};

/** ¿Es un día AAAA-MM-DD que existe? Ida y vuelta: 2026-02-31 y el 29-feb de un año no bisiesto no pasan. */
const diaValido = (dia: unknown): dia is string => typeof dia === "string" && DIA_ISO.test(dia) && diaIso(aFecha(dia)) === dia;

/** Se queda con lo válido y dice cuántos descartó. */
const filtrar = <T,>(filas: readonly T[], vale: (fila: T) => boolean): { readonly buenas: T[]; readonly descartadas: number } => {
  const buenas = filas.filter(vale);
  return { buenas, descartadas: filas.length - buenas.length };
};

/**
 * Ordena por día; de un día repetido queda el último cierre recibido; lo que no es cifra queda null. Las filas con un día
 * que no existe se descartan; si dias y valores no tienen el mismo largo no se pueden alinear y se descarta todo.
 */
function ordenar(c: CierresHoja): { readonly dias: string[]; readonly valores: (number | null)[]; readonly descartadas: number } {
  if (c.dias.length !== c.valores.length) return { dias: [], valores: [], descartadas: Math.max(c.dias.length, c.valores.length) };
  const { buenas, descartadas } = filtrar(c.dias.map((_, i) => i), (i) => diaValido(c.dias[i]));
  const orden = buenas.sort((a, b) => (c.dias[a]! < c.dias[b]! ? -1 : c.dias[a]! > c.dias[b]! ? 1 : a - b));
  const dias: string[] = [];
  const valores: (number | null)[] = [];
  for (const i of orden) {
    const valor = Number.isFinite(c.valores[i]) ? c.valores[i]! : null;
    if (dias[dias.length - 1] === c.dias[i]) valores[valores.length - 1] = valor;
    else { dias.push(c.dias[i]!); valores.push(valor); }
  }
  return { dias, valores, descartadas };
}

function rangosDe(dias: readonly string[]): RangoHoja[] {
  if (dias.length === 0) return [];
  const primero = dias[0]!;
  const ultimo = aFecha(dias[dias.length - 1]!);
  return RANGOS.map(([clave, meses]) => {
    const objetivo = meses === null ? primero : diaIso(restarMeses(ultimo, meses));
    // null = el objetivo es anterior a la primera rueda: la historia no alcanza y el rango arranca en la primera.
    const inicio = indiceDeRueda(dias, objetivo) ?? 0;
    return { clave, inicio, desde: dias[inicio]!, cubre: primero <= objetivo };
  });
}

const LADOS: readonly string[] = ["COMPRA", "VENTA"];

function hechosDe(e: EntradaSerieHoja, dias: readonly string[]): { readonly hechos: HechoHoja[]; readonly descartadas: number } {
  const ubicar = (fecha: string) => {
    const indice = indiceDeRueda(dias, fecha);
    return { indice, rueda: indice === null ? null : dias[indice]!, fuera: indice === null };
  };
  const ordenes = filtrar(e.ordenes, (o) => diaValido(o.fecha) && LADOS.includes(o.lado));
  const exs = filtrar(e.fechasEx, (x) => diaValido(x.fecha));
  const limite = e.hoy !== undefined && diaValido(e.hoy) ? e.hoy : dias[dias.length - 1] ?? null;
  const deOrdenes = ordenes.buenas.map((o): HechoHoja => ({ id: `orden:${o.id}`, tipo: o.lado === "COMPRA" ? "compra" : "venta", fecha: o.fecha, cantidad: o.cantidad, precio: o.precio, resultado: o.resultado, ...ubicar(o.fecha) }));
  const pasadas = exs.buenas.filter((x) => limite === null || x.fecha <= limite);
  const deEx = pasadas.map((x): HechoHoja => ({ id: `ex:${x.id}`, tipo: "dividendo", fecha: x.fecha, cantidad: null, precio: x.valor, resultado: x.resultado, ...ubicar(x.fecha) }));
  const hechos = [...deOrdenes, ...deEx].sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : ORDEN_DEL_DIA[a.tipo] - ORDEN_DEL_DIA[b.tipo]));
  return { hechos, descartadas: ordenes.descartadas + exs.descartadas };
}

function escisionesDe(e: EntradaSerieHoja, dias: readonly string[]): { readonly escisiones: EscisionUbicada[]; readonly descartadas: number } {
  const { buenas, descartadas } = filtrar(e.escisiones ?? [], (x) => diaValido(x.fecha));
  const escisiones = buenas
    .map((x): EscisionUbicada => {
      const indice = indiceDeRueda(dias, x.fecha);
      return { id: `escision:${x.id}`, fecha: x.fecha, indice, rueda: indice === null ? null : dias[indice]!, fuera: indice === null };
    })
    .sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0));
  return { escisiones, descartadas };
}

export function armarSerieHoja(e: EntradaSerieHoja): SerieHoja {
  const { dias, valores, descartadas: malosCierres } = ordenar(e.cierres);
  const { hechos, descartadas: malosHechos } = hechosDe(e, dias);
  const { escisiones, descartadas: malasEscisiones } = escisionesDe(e, dias);
  return {
    dias, valores, primerDia: dias[0] ?? null, ultimo: dias.length - 1, rangos: rangosDe(dias), hechos, escisiones,
    descartadas: malosCierres + malosHechos + malasEscisiones,
  };
}
