/**
 * El CSV con el neto real que Trii paga de cada dividendo (INV-SPEC-28, F3: la comisión de dividendo): el contrato del
 * archivo. Puro; todo o nada (lo lee src/datos-oficiales/registro/archivo.ts: tope, UTF-8 estricto, encabezado exacto,
 * sin caracteres de control ni invisibles).
 *   fecha,nemotecnico,neto,fuente
 * - Una fila por dividendo ya cargado: `fecha` es la de pago (AAAA-MM-DD, no posterior a hoy en Bogotá) y
 *   `nemotecnico` la especie tal como la resuelve el importador de Trii (simboloTrii o nemotecnico). `neto` es lo que
 *   Trii pagó de verdad: punto decimal, sin signo, miles ni exponente, hasta 4 decimales y mayor que 0 (canónico, sin
 *   ceros de sobra). `fuente` solo admite `APP_TRII` (de dónde salió la cifra).
 * - Dos filas con la misma fecha y especie → FILA_REPETIDA (en la segunda): un dividendo, un neto.
 * - Topes: MAX_BYTES_COMISION y MAX_FILAS_COMISION (las de datos, sin el encabezado).
 * Los hallazgos llevan línea, columna y código, nunca el valor (son datos del dueño).
 */
import type { Crudo } from "../../cifrado/campos";
import { leerArchivoRegistro } from "../../datos-oficiales/registro/archivo";
import type { Hallazgo } from "../../datos-oficiales/registro/hallazgos";
import { ESCALA_MONTO, leerDecimal, leerFechaIso, leerNemotecnico, type ResultadoValor } from "../../importacion/trii/valores";
import { diaIso } from "../../precios/horario";

export const ENCABEZADO_COMISION: readonly string[] = ["fecha", "nemotecnico", "neto", "fuente"];
export const MAX_BYTES_COMISION = 256 * 1024;
export const MAX_FILAS_COMISION = 2000;
/** La única fuente admitida del neto: lo que muestra la app de Trii. */
export const FUENTE_APP_TRII = "APP_TRII";

export interface FilaComision {
  /** Número del registro en el archivo (el encabezado es el 1). */
  readonly linea: number;
  readonly fecha: Date;
  /** La especie en mayúsculas, como la lee el importador de Trii. */
  readonly nemotecnico: string;
  /** Texto decimal canónico, > 0, para Prisma.Decimal sin pasar por punto flotante. */
  readonly neto: string;
  /** La fila tal cual vino: se guarda cifrada en fila_fuente (#11). */
  readonly crudo: Crudo;
}

export type LecturaComision =
  | { readonly ok: true; readonly sha256: string; readonly filas: readonly FilaComision[] }
  | { readonly ok: false; readonly sha256: string; readonly hallazgos: readonly Hallazgo[] };

/** La clave de una fila dentro del archivo: el día de pago y la especie. */
export const claveFila = (f: Pick<FilaComision, "fecha" | "nemotecnico">): string => `${diaIso(f.fecha)}|${f.nemotecnico}`;

function leerFecha(texto: string, hoy: Date): ResultadoValor<Date> {
  const r = leerFechaIso(texto);
  if (!r.ok) return r;
  return r.valor.getTime() > hoy.getTime() ? { ok: false, codigo: "FECHA_FUTURA" } : r;
}

function leerNeto(texto: string): ResultadoValor<string> {
  const r = leerDecimal(texto, ESCALA_MONTO);
  if (!r.ok) return r;
  return r.valor.startsWith("-") || r.valor === "0" ? { ok: false, codigo: "VALOR_NO_POSITIVO" } : r;
}

const leerFuente = (texto: string): ResultadoValor<string> => (texto === FUENTE_APP_TRII ? { ok: true, valor: texto } : { ok: false, codigo: "FUENTE_DESCONOCIDA" });

type LecturaFila = { readonly ok: true; readonly fila: FilaComision } | { readonly ok: false; readonly hallazgos: readonly Hallazgo[] };

function interpretarFila(celdas: readonly string[], linea: number, crudo: Crudo, hoy: Date): LecturaFila {
  const [fechaTxt = "", especieTxt = "", netoTxt = "", fuenteTxt = ""] = celdas;
  const hallazgos: Hallazgo[] = [];
  const tomar = <T>(columna: string, r: ResultadoValor<T>): T | undefined => {
    if (r.ok) return r.valor;
    hallazgos.push({ linea, columna, codigo: r.codigo });
    return undefined;
  };
  const fecha = tomar("fecha", leerFecha(fechaTxt, hoy));
  const nemotecnico = tomar("nemotecnico", leerNemotecnico(especieTxt));
  const neto = tomar("neto", leerNeto(netoTxt));
  const fuente = tomar("fuente", leerFuente(fuenteTxt));
  if (fecha === undefined || nemotecnico === undefined || neto === undefined || fuente === undefined) return { ok: false, hallazgos };
  return { ok: true, fila: { linea, fecha, nemotecnico, neto, crudo } };
}

/** `hoy`: la fecha de negocio en Bogotá (medianoche UTC): una fila posterior se rechaza. */
export function leerCsvComision(bytes: Uint8Array, hoy: Date): LecturaComision {
  const archivo = leerArchivoRegistro(bytes, { encabezado: ENCABEZADO_COMISION, maxBytes: MAX_BYTES_COMISION, maxFilas: MAX_FILAS_COMISION });
  if (!archivo.ok) return archivo;
  const hallazgos: Hallazgo[] = [];
  const filas: FilaComision[] = [];
  const vistas = new Set<string>();
  for (const f of archivo.filas) {
    const r = interpretarFila(f.celdas, f.numero, f.crudo, hoy);
    if (!r.ok) {
      hallazgos.push(...r.hallazgos);
      continue;
    }
    const clave = claveFila(r.fila);
    if (vistas.has(clave)) hallazgos.push({ linea: f.numero, columna: null, codigo: "FILA_REPETIDA" });
    vistas.add(clave);
    filas.push(r.fila);
  }
  return hallazgos.length > 0 ? { ok: false, sha256: archivo.sha256, hallazgos } : { ok: true, sha256: archivo.sha256, filas };
}
