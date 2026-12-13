/**
 * Catálogo de acciones de la BVC en `instrumento` (E2b-Y, plan §1 y §2b), sin migración: crea solo los nemotécnicos que no
 * existen (los busca por `nemotecnico` o por `simboloTrii`, como la importación de Trii) y NUNCA actualiza ni borra.
 * `tipo ACCION`, `nombre` = el nemotécnico y COP y `activo` por omisión. Ensayo por omisión; con `aplicar`, crea. Repetirlo da 0
 * por crear. La lista no entra al repo (incluye especies del portafolio): llega por el sobre.
 */
import type { PrismaClient } from "@prisma/client";
import { MAX_ERRORES_CONTADOS, MAX_ERRORES_LISTADOS } from "../csv-cierres";
import type { CodigoLista } from "../lista-nemos";
import type { Reporte } from "../reporte";

export const MAX_BYTES_CATALOGO = 16_384;
export const MAX_NEMOS_CATALOGO = 300;
const NEMOTECNICO = /^[A-Z0-9]{2,20}$/;
const IMPRIMIBLE = /^[\x20-\x7e]*$/;

export type ResultadoCatalogoLeido =
  | { readonly ok: true; readonly nemos: readonly string[] }
  | { readonly ok: false; readonly errores: readonly { readonly linea: number; readonly codigo: CodigoLista }[]; readonly totalErrores: number };

/** El código que descarta la línea, o null si es un nemotécnico válido y nuevo. */
function codigoDe(texto: string, vistos: ReadonlySet<string>): CodigoLista | null {
  if (!IMPRIMIBLE.test(texto)) return "NO_ASCII";
  if (!NEMOTECNICO.test(texto)) return "NEMOTECNICO_FORMATO";
  if (vistos.has(texto)) return "NEMO_REPETIDO";
  return vistos.size >= MAX_NEMOS_CATALOGO ? "DEMASIADOS_NEMOS" : null;
}

/**
 * Un nemotécnico por línea (`[A-Z0-9]{2,20}`); las vacías y las de «#» se saltan; tolera CR y la última sin LF. Todo o nada.
 * Los errores traen línea y código, nunca el nemotécnico.
 */
export function leerCatalogo(bytes: Uint8Array): ResultadoCatalogoLeido {
  const vistos = new Set<string>();
  const nemos: string[] = [];
  const errores: { linea: number; codigo: CodigoLista }[] = [];
  let totalErrores = 0;
  for (const [i, cruda] of Buffer.from(bytes).toString("latin1").split("\n").entries()) {
    const texto = cruda.endsWith("\r") ? cruda.slice(0, -1) : cruda;
    if (texto === "" || texto.startsWith("#")) continue;
    const codigo = codigoDe(texto, vistos);
    if (codigo === null) {
      vistos.add(texto);
      nemos.push(texto);
      continue;
    }
    totalErrores += 1;
    if (errores.length < MAX_ERRORES_LISTADOS) errores.push({ linea: i + 1, codigo });
    if (totalErrores >= MAX_ERRORES_CONTADOS) break;
  }
  if (totalErrores === 0 && nemos.length === 0) return { ok: false, errores: [{ linea: 1, codigo: "SIN_NEMOS" }], totalErrores: 1 };
  return totalErrores > 0 ? { ok: false, errores, totalErrores } : { ok: true, nemos };
}

export interface ResultadoCatalogo {
  readonly enLista: number;
  /** Ya estaban (por nemotécnico o por símbolo de Trii): no se tocan. */
  readonly existentes: number;
  /** Los que se crean (con `aplicar`) o se crearían (ensayo). */
  readonly creados: number;
  readonly aplicado: boolean;
}

export async function importarCatalogo(db: PrismaClient, nemos: readonly string[], o: { readonly aplicar: boolean }): Promise<ResultadoCatalogo> {
  if (nemos.length === 0) return { enLista: 0, existentes: 0, creados: 0, aplicado: o.aplicar };
  const filas = await db.instrumento.findMany({
    where: { OR: [{ nemotecnico: { in: [...nemos] } }, { simboloTrii: { in: [...nemos] } }] }, select: { id: true, nemotecnico: true, simboloTrii: true },
  });
  const conocidos = new Set(filas.flatMap((f) => [f.nemotecnico, f.simboloTrii]).filter((n): n is string => n !== null));
  const faltan = nemos.filter((n) => !conocidos.has(n));
  if (o.aplicar && faltan.length > 0) {
    await db.$transaction(async (tx) => {
      for (const nemotecnico of faltan) await tx.instrumento.create({ data: { tipo: "ACCION", nemotecnico, nombre: nemotecnico } });
    });
  }
  return { enLista: nemos.length, existentes: nemos.length - faltan.length, creados: faltan.length, aplicado: o.aplicar };
}

/** Solo conteos y el modo: nunca nemotécnicos. */
export function reporteCatalogo(r: ResultadoCatalogo): Reporte {
  const modo = r.aplicado ? "APLICAR (crea)" : "ENSAYO (no escribe)";
  const lineas = [
    `Modo: ${modo} · nemotécnicos en la lista: ${r.enLista} · ya existían: ${r.existentes} · ${r.aplicado ? "creados" : "por crear"}: ${r.creados}`,
    ...(!r.aplicado && r.creados > 0 ? ["Siguiente: repita con --aplicar y después otra vez en ensayo (debe dar 0 por crear)."] : []),
    ...(r.aplicado ? ["Siguiente: repita en ensayo (debe dar 0 por crear)."] : []),
  ];
  return { lineas, codigoSalida: 0 };
}
