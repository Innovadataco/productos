/**
 * `actualizar-trm` (PR 1 de las series en el servicio): la tarea `trm` del servicio inv-008-precios. Pide a la SFC
 * (datos.gov.co, 32sa-8pi3) las vigencias de la TRM de los últimos MARGEN_TRM_DIAS días (y la de mañana, que la SFC
 * publica por adelantado) y las guarda por el camino ÚNICO de las series, guardarSeries (series/guardar.ts), sin pasar
 * por un CSV: lo ya guardado igual no se escribe, y una vigencia revisada retira la anterior. Mismo camino de lectura
 * que scripts/exportar-trm.ts (obtenerTrm, de trm-sfc.ts).
 * - `hoy` es la fecha de negocio en Colombia (fechaEnBogota) del reloj inyectado; el rango va de hoy − MARGEN_TRM_DIAS a
 *   hoy + el adelanto de la TRM en el catálogo. El margen cubre que la SFC revise una vigencia varias semanas después.
 * - Todo se inyecta (buscador, base, reloj, guardado, salida): se prueba en proceso con falsos; scripts/actualizar-trm.ts
 *   solo cablea el proceso.
 * - Imprime solo conteos, códigos y fechas; nunca valores de la TRM, la URL de la SFC ni el mensaje de un error.
 * Salida: 0 bien (también sin cambios) · 3 con filas descartadas, con días que una revisión dejó sin vigencia o con un
 * fallo de la serie en el balance · 1 si la SFC falló (TRM_*), no llegaron filas, el catálogo no trae la TRM o la base
 * lanzó · 2 por uso (esta tarea no lleva argumentos).
 */
import type { PrismaClient } from "@prisma/client";
import { CATALOGO, type SerieCatalogo } from "../catalogo";
import { guardarSeries, type BalanceSerie, type SerieAGuardar } from "../series/guardar";
import type { BuscarHttp } from "../../lib/http-acotado";
import { sumarDias } from "../../plan/fechas";
import { detalleDeError } from "../../precios/guardar";
import { diaIso, fechaEnBogota } from "../../precios/horario";
import { CODIGO_TRM, FUENTE_TRM, TIEMPO_MAXIMO_TRM_MS, obtenerTrm, trmDelCatalogo } from "./trm-sfc";

/** Cuántos días hacia atrás se vuelve a pedir en cada corrida (la SFC puede revisar una vigencia reciente). */
export const MARGEN_TRM_DIAS = 35;

export const USO_ACTUALIZAR_TRM = [
  "Uso: node servicio-precios.mjs trm   (o scripts/actualizar-trm.ts)",
  `  Pide a la SFC (datos.gov.co, dataset 32sa-8pi3) la TRM de los últimos ${MARGEN_TRM_DIAS} días y la de mañana, y la guarda. No lleva argumentos.`,
  "  Salida: 0 bien · 3 filas descartadas, días sin vigencia o un fallo al guardar · 1 la SFC falló, sin filas o error de la base · 2 uso.",
].join("\n");

const AVISE = "avise al CEO de 008 (la fuente o el catálogo cambiaron)";
const INDICACION: ReadonlyMap<string, string> = new Map([
  ["TRM_RED", `no se pudo consultar la SFC (red o plazo de ${TIEMPO_MAXIMO_TRM_MS / 1000} s)`],
  ["TRM_TIPO", "la SFC no respondió JSON (¿una página de error o de mantenimiento?)"],
  ["TRM_FORMATO", "respuesta rara o demasiado grande"],
  ["TRM_TRUNCADO", "la respuesta llegó al límite de filas"],
  ["TRM_UNIDAD", `una vigencia no viene en COP: ${AVISE}`],
  ["TRM_VIGENCIA", `una vigencia pasa de los días que admite el catálogo: ${AVISE}`],
  ["TRM_SOLAPE", `dos vigencias de la fuente se solapan: ${AVISE}`],
  ["TRM_CATALOGO", `el catálogo no trae la TRM como TRAMO con la fuente ${FUENTE_TRM}: ${AVISE}`],
  ["TRM_RANGO_INVALIDO", "el rango pedido está al revés"],
  ["SIN_FILAS", "la SFC no trajo vigencias en el rango (o todas se descartaron)"],
  ["SIN_BALANCE", "guardarSeries no devolvió el balance de la TRM"],
  ["ERROR_BASE", "la base de datos falló al guardar"],
]);
const INDICACION_HTTP = "la SFC respondió con error HTTP";

export type GuardarSeries = (db: PrismaClient, series: readonly SerieAGuardar[]) => Promise<readonly BalanceSerie[]>;

export interface EntornoActualizarTrm {
  /** process.argv.slice(2): esta tarea no lleva argumentos. */
  readonly argv: readonly string[];
  readonly ahora: Date;
  /** El `fetch` fijo del servicio (o uno falso en las pruebas). */
  readonly buscar: BuscarHttp;
  readonly db: PrismaClient;
  /** El camino único de escritura; se inyecta solo en las pruebas. */
  readonly guardar?: GuardarSeries;
  /** Una línea a stdout. */
  readonly salida: (linea: string) => void;
  /** Una línea a stderr. */
  readonly error: (linea: string) => void;
  /** El de 008; se inyecta solo en las pruebas. */
  readonly catalogo?: readonly SerieCatalogo[];
}

const lineaFallo = (codigo: string, extra = ""): string =>
  `❌ ${codigo} · ${INDICACION.get(codigo) ?? (codigo.startsWith("TRM_HTTP_") ? INDICACION_HTTP : "fallo de la fuente")}${extra}; no se guardó la TRM.`;

const lineaDescartes = (n: number): string =>
  `⚠️  TRM · ${n} fila(s) descartada(s) (TRM_VALOR_INVALIDO): valor ausente o fuera de la escala o el rango del catálogo.`;

/** Lo que hay que decir de un balance: éxito, avisos y el código de salida (3 si hay algún aviso). */
function reporteBalance(b: BalanceSerie, descartadas: number, desde: Date, hasta: Date): { readonly lineas: readonly string[]; readonly codigo: 0 | 3 } {
  const ultimo = b.ultimoHasta === null ? "sin datos" : `hasta ${diaIso(b.ultimoHasta)}`;
  const avisos = [
    ...(descartadas > 0 ? [lineaDescartes(descartadas)] : []),
    ...(b.diasDescubiertos > 0 ? [`⚠️  TRM · ${b.diasDescubiertos} día(s) quedaron sin vigencia tras una revisión de la fuente: revíselo.`] : []),
    ...(b.fallo === null ? [] : [`⚠️  TRM · ${b.fallo.codigo}${b.fallo.detalle ? ` (${b.fallo.detalle})` : ""}: ${b.fallo.sinGuardar} fila(s) sin guardar.`]),
  ];
  const resumen =
    `✅ TRM · SFC (datos.gov.co, 32sa-8pi3) · rango ${diaIso(desde)} a ${diaIso(hasta)} · vigencias leídas: ${b.filas} · nuevas: ${b.nuevas}` +
    ` · revisadas: ${b.revisadas} · retiradas: ${b.retiradas} · sin cambios: ${b.sinCambios} · descartadas: ${descartadas} · ${ultimo}`;
  return { lineas: [resumen, ...avisos], codigo: avisos.length > 0 ? 3 : 0 };
}

/** El rango que se pide: [hoy − MARGEN_TRM_DIAS, hoy + el adelanto de la TRM]. */
export function rangoActualizarTrm(hoy: Date, adelantoDias: number): { readonly desde: Date; readonly hasta: Date } {
  return { desde: sumarDias(hoy, -MARGEN_TRM_DIAS), hasta: sumarDias(hoy, adelantoDias) };
}

/** Guarda por el camino único; si la base lanza, solo el nombre del error. */
async function guardarTrm(e: EntornoActualizarTrm, serie: SerieAGuardar): Promise<{ readonly ok: true; readonly balance: BalanceSerie | undefined } | { readonly ok: false; readonly detalle: string }> {
  try {
    const balances = await (e.guardar ?? guardarSeries)(e.db, [serie]);
    return { ok: true, balance: balances.find((b) => b.codigo === CODIGO_TRM) };
  } catch (error) {
    return { ok: false, detalle: detalleDeError(error) };
  }
}

/** El CLI entero (scripts/actualizar-trm.ts solo cablea el proceso): devuelve el código de salida. */
export async function correrActualizarTrm(e: EntornoActualizarTrm): Promise<0 | 1 | 2 | 3> {
  if (e.argv.length > 0) {
    e.error("❌ Argumentos inválidos: esta tarea no lleva argumentos.");
    e.error(USO_ACTUALIZAR_TRM);
    return 2;
  }
  const trm = trmDelCatalogo(e.catalogo ?? CATALOGO);
  if (!trm) {
    e.error(lineaFallo("TRM_CATALOGO"));
    return 1;
  }
  const { desde, hasta } = rangoActualizarTrm(fechaEnBogota(e.ahora), trm.serie.adelantoMaximoDias);
  const leida = await obtenerTrm({ desde, hasta }, e.buscar, trm);
  if (!leida.ok) {
    e.error(lineaFallo(leida.codigo));
    return 1;
  }
  if (leida.valores.length === 0) {
    if (leida.descartadas > 0) e.error(lineaDescartes(leida.descartadas));
    e.error(lineaFallo("SIN_FILAS"));
    return 1;
  }
  const guardado = await guardarTrm(e, { codigo: CODIGO_TRM, fuente: trm.serie.fuente, valores: leida.valores });
  if (!guardado.ok) {
    e.error(lineaFallo("ERROR_BASE", ` (${guardado.detalle})`));
    return 1;
  }
  if (guardado.balance === undefined) {
    e.error(lineaFallo("SIN_BALANCE"));
    return 1;
  }
  const reporte = reporteBalance(guardado.balance, leida.descartadas, desde, hasta);
  for (const linea of reporte.lineas) e.salida(linea);
  return reporte.codigo;
}
