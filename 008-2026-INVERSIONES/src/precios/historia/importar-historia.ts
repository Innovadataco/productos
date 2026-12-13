/**
 * `importar-historia` (E2b-Y, plan §2c, vía B en el migrador): guarda los cierres del CSV que exportó el Mac con
 * `guardarHistoria` (src/precios/guardar.ts), que SOLO inserta en días vacíos: nunca retira, actualiza ni re-verifica.
 * A diferencia de `importarPrecios`: toma las acciones activas SIN exigir lotes (el catálogo no los tiene), y no usa el camino
 * que revisa con retiro y reinserción ni el que retira días. Recibe el CSV ya leído y validado entero (csv-cierres.ts).
 * - Un nemotécnico del CSV sin acción activa no escribe nada y se informa por su primera línea (ESPECIE_NO_REGISTRADA).
 * - Si la especie tiene otro símbolo de Yahoo vigente, sus cierres no son los que pidió el exportador (SIMBOLO_DISTINTO).
 * - Ensayo por omisión (`aplicar: false`): mismas lecturas y mismos conteos, sin escribir. Después de aplicar, un segundo ensayo
 *   debe dar NUEVO = 0.
 */
import type { PrismaClient } from "@prisma/client";
import { ErrorArgumentosCarga, leerConParseArgs } from "../../cli/opciones";
import { simboloDe } from "../actualizar";
import type { EspecieCsv } from "../csv-cierres";
import { guardarHistoria, type EspecieAGuardar, type ResultadoGuardadoHistoria } from "../guardar";
import { fechaEnBogota } from "../horario";
import type { EspecieSinGuardar, LecturaValida } from "../importar";
import type { Reporte } from "../reporte";
import type { ResultadoYahoo } from "../yahoo";

export const USO_IMPORTAR_HISTORIA = [
  "Uso: tsx scripts/importar-historia.ts --archivo <historia.csv> [--aplicar]",
  "  Guarda el CSV de la historia (src/precios/csv-cierres.ts) SOLO en días vacíos: nunca retira ni pisa un cierre.",
  "  Sin --aplicar es un ensayo: mismos conteos, sin escribir. Valida el archivo entero antes de abrir la base.",
  "  Salida: 0 bien · 3 con avisos (DIFIERE, especies sin registrar, fallos) · 2 uso o archivo ilegible · 1 CSV rechazado o error.",
].join("\n");

export interface ArgumentosArchivo {
  readonly archivo: string;
  readonly aplicar: boolean;
}

/** `--archivo <ruta> [--aplicar]` (también lo usa importar-catalogo). Lanza ErrorArgumentosCarga sin repetir lo escrito. */
export function leerArgumentosArchivo(argv: readonly string[]): ArgumentosArchivo {
  // Como en los demás CLI de la vía B: ni `--opcion=valor` ni `--` (parseArgs los admitiría).
  const lectura = argv.some((x) => x.startsWith("-") && x.includes("=")) ? null : leerConParseArgs(argv, { archivo: { type: "string" }, aplicar: { type: "boolean" } });
  if (!lectura || lectura.repetidas.length > 0) throw new ErrorArgumentosCarga("Uso inválido: solo --archivo <ruta> y --aplicar, una vez cada una y sin argumentos sueltos.");
  const archivo = lectura.valores.archivo;
  if (archivo === undefined || archivo === "" || archivo.startsWith("-")) throw new ErrorArgumentosCarga("Falta --archivo <ruta> (un valor que no empiece por «-»).");
  return { archivo, aplicar: lectura.valores.aplicar === true };
}

export interface ResultadoImportacionHistoria {
  readonly filas: number;
  readonly especiesCsv: number;
  readonly sinEspecie: readonly EspecieSinGuardar[];
  readonly aplicado: boolean;
  readonly guardado: ResultadoGuardadoHistoria;
}

/** Los cierres del CSV, solo si el símbolo de Yahoo de la especie es el que pidió el exportador. */
async function delCsv(db: PrismaClient, instrumentoId: string, e: EspecieCsv, hasta: Date): Promise<ResultadoYahoo> {
  const simbolo = await simboloDe(db, instrumentoId, e.nemotecnico, hasta);
  return simbolo === `${e.nemotecnico}.CL` ? { ok: true, cierres: [...e.cierres] } : { ok: false, codigo: "SIMBOLO_DISTINTO" };
}

export async function importarHistoria(db: PrismaClient, csv: LecturaValida, o: { readonly ahora: Date; readonly aplicar: boolean }): Promise<ResultadoImportacionHistoria> {
  const nemos = csv.especies.map((e) => e.nemotecnico);
  const instrumentos = await db.instrumento.findMany({ where: { tipo: "ACCION", activo: true, nemotecnico: { in: nemos } }, select: { id: true, nemotecnico: true } });
  const idDe = new Map(instrumentos.map((i) => [i.nemotecnico, i.id]));
  const sinEspecie = csv.especies.filter((e) => !idDe.has(e.nemotecnico)).map((e) => ({ linea: e.primeraLinea, codigo: "ESPECIE_NO_REGISTRADA" as const }));
  const hoy = fechaEnBogota(o.ahora);
  const vigenciaSimbolo = csv.hasta < hoy ? csv.hasta : hoy;
  const fuentes: EspecieAGuardar[] = csv.especies.flatMap((e) => {
    const instrumentoId = idDe.get(e.nemotecnico);
    return instrumentoId ? [{ instrumentoId, traer: () => delCsv(db, instrumentoId, e, vigenciaSimbolo) }] : [];
  });
  const guardado = await guardarHistoria(db, fuentes, { desde: csv.desde, hasta: csv.hasta, ahora: o.ahora, aplicar: o.aplicar });
  return { filas: csv.filas, especiesCsv: csv.especies.length, sinEspecie, aplicado: o.aplicar, guardado };
}

function avisos(r: ResultadoImportacionHistoria): string[] {
  const g = r.guardado;
  return [
    ...(g.clasificaciones.DIFIERE === 0 ? [] : [`⚠️  ${g.clasificaciones.DIFIERE} día(s) con un cierre distinto del que ya había (DIFIERE): no se pisaron; decide el Líder.`]),
    ...(r.sinEspecie.length === 0 ? [] : [`⚠️  ${r.sinEspecie.length} especie(s) del CSV sin acción activa (ESPECIE_NO_REGISTRADA), por su primera línea: ${r.sinEspecie.map((s) => s.linea).join(", ")}.`]),
    ...(g.fallidas.length === 0 ? [] : [`⚠️  ${g.fallidas.length} especie(s) con fallo:`, ...g.fallidas.map((f) => `   · especie ${f.instrumentoId} · ${f.codigo}${f.detalle ? ` · ${f.detalle}` : ""} · barras: ${f.barrasGuardadas} · fallidas: ${f.barrasFallidas}`)]),
    ...(g.omitidas.SIN_CALENDARIO === 0 ? [] : [`⚠️  ${g.omitidas.SIN_CALENDARIO} barra(s) sin guardar porque calendario_bvc no cubre su año.`]),
  ];
}

function siguiente(r: ResultadoImportacionHistoria): string[] {
  if (!r.aplicado) return r.guardado.clasificaciones.NUEVO > 0 ? ["Siguiente: repita con --aplicar y después otra vez en ensayo (NUEVO debe dar 0)."] : [];
  return ["Siguiente: repita en ensayo (NUEVO debe dar 0)."];
}

/** Solo conteos, códigos, números de línea e ids internos: nunca nemotécnicos ni precios. Sale con 3 si hay algo que atender. */
export function reporteImportacionHistoria(r: ResultadoImportacionHistoria): Reporte {
  const g = r.guardado;
  const c = g.clasificaciones;
  const lineas = [
    `Modo: ${r.aplicado ? "APLICAR (inserta)" : "ENSAYO (no escribe)"} · ${r.especiesCsv} especie(s) en el CSV · filas: ${r.filas}`,
    `   por día · NUEVO: ${c.NUEVO} · IGUAL: ${c.IGUAL} · DIFIERE: ${c.DIFIERE} · OTRA_FUENTE: ${c.OTRA_FUENTE} · RETIRADO: ${c.RETIRADO}`,
    `   omitidas · aún no definitivas: ${g.omitidas.HORARIO} · día no hábil: ${g.omitidas.NO_HABIL} · sin negociación: ${g.omitidas.SIN_NEGOCIACION} · sin calendario: ${g.omitidas.SIN_CALENDARIO}`,
  ];
  const a = avisos(r);
  return { lineas: [...lineas, ...a, ...siguiente(r)], codigoSalida: a.length > 0 ? 3 : 0 };
}
