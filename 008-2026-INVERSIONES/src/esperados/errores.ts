/**
 * INV-SPEC-18 · F3b · El error del recálculo de los esperados y la huella de un fallo. Puro: sin base ni servidor.
 * Un fallo sube SIEMPRE como `ErrorEsperados` con un código en mayúsculas (A-Z, 0-9, _): el mensaje de un error de la base o del cálculo puede traer
 * nemotécnicos, ids o valores, así que nunca se propaga ni se imprime; cualquier otro error se traduce a ERROR_INTERNO.
 * Códigos sin valores para diagnosticar: BASE_NO_DISPONIBLE (la base no responde), BASE_OCUPADA (venció el lock_timeout del candado: SQLSTATE 55P03),
 * RESTRICCION_VIOLADA (CHECK, NOT NULL o único que no es un choque) y MODULO_NO_CARGA (el módulo del recálculo no se pudo importar).
 */
import { tieneCodigo } from "../lib/choques";
import { huellaDeRecalculo, type OrigenRecalculo } from "./huella";
import type { ConteosPlan } from "./planificar";

export class ErrorEsperados extends Error {
  constructor(readonly codigo: string) {
    super(codigo);
    this.name = "ErrorEsperados";
  }
}

export const CODIGO_ERROR_INTERNO = "ERROR_INTERNO";
const CODIGO_VALIDO = /^[A-Z][A-Z0-9_]*$/;

/** Los conteos de un fallo: no afirma que se calculó ni que se escribió nada. */
const SIN_CONTEOS: ConteosPlan = { nuevos: 0, versiones: 0, anulados: 0, sinCambios: 0, provisionales: 0, revisar: 0, intactos: 0 };

/** El código con el que se informa un error: el propio de un `ErrorEsperados` bien formado; cualquier otro, ERROR_INTERNO (sin su mensaje). */
export function codigoDeError(error: unknown): string {
  return error instanceof ErrorEsperados && CODIGO_VALIDO.test(error.codigo) ? error.codigo : CODIGO_ERROR_INTERNO;
}

/** `[esperados] origen=… nuevos=0 … codigo=<CODIGO>`: la huella de un recálculo que falló, solo con el código. */
export function huellaDeFallo(origen: OrigenRecalculo, error: unknown): string {
  return huellaDeRecalculo(origen, SIN_CONTEOS, codigoDeError(error));
}

/** Los errores de conexión de Prisma (P1001 no alcanza, P1002 tiempo, P1008 tiempo de operación, P1017 cierre del servidor). */
const CODIGOS_BASE_NO_DISPONIBLE = ["P1001", "P1002", "P1008", "P1017"] as const;
/** SQLSTATE de CHECK (23514), NOT NULL (23502) y único (23505), como palabra suelta en el mensaje de un error sin código. */
const SQLSTATE_RESTRICCION = /\b(?:23514|23502|23505)\b/;
/** SQLSTATE 55P03 (lock_not_available: venció el `lock_timeout` del candado), como palabra suelta en el mensaje de un error sin código. */
const SQLSTATE_BASE_OCUPADA = /\b55P03\b/;
/** Los SQLSTATE de una restricción violada que se diagnostican en un error de sentencia cruda. */
const SQLSTATE_RESTRICCION_CRUDO: ReadonlySet<string> = new Set(["23514", "23502", "23505"]);
/** Un SQLSTATE son exactamente cinco caracteres (dígitos y mayúsculas). */
const FORMA_SQLSTATE = /^[0-9A-Z]{5}$/;
/** El código de Prisma de una sentencia cruda ($executeRaw, $queryRaw) que falló en la base. */
const CODIGO_SENTENCIA_CRUDA = "P2010";

const esErrorDePrisma = (error: unknown, nombre: string): error is Error => error instanceof Error && error.name === nombre;

/** El SQLSTATE de un P2010, leído SOLO de `meta.code` (el mensaje trae valores y no se mira); null si no hay uno de cinco caracteres. */
function sqlstateDeSentenciaCruda(error: unknown): string | null {
  if (!tieneCodigo(error, CODIGO_SENTENCIA_CRUDA)) return null;
  const codigo = ((error as { meta?: { code?: unknown } | null }).meta ?? null)?.code;
  return typeof codigo === "string" && FORMA_SQLSTATE.test(codigo) ? codigo : null;
}

const esBaseNoDisponible = (error: unknown): boolean =>
  esErrorDePrisma(error, "PrismaClientInitializationError") || tieneCodigo(error, ...CODIGOS_BASE_NO_DISPONIBLE);

/** El código de una violación o un bloqueo de la base: por `meta.code` de un P2010 o por el mensaje de un error sin código; null si no es ninguno. */
function codigoPorSqlstate(error: unknown): "BASE_OCUPADA" | "RESTRICCION_VIOLADA" | null {
  const sqlstate = sqlstateDeSentenciaCruda(error);
  if (sqlstate !== null) {
    if (sqlstate === "55P03") return "BASE_OCUPADA";
    return SQLSTATE_RESTRICCION_CRUDO.has(sqlstate) ? "RESTRICCION_VIOLADA" : null;
  }
  if (!esErrorDePrisma(error, "PrismaClientUnknownRequestError")) return null;
  if (SQLSTATE_BASE_OCUPADA.test(error.message)) return "BASE_OCUPADA";
  return SQLSTATE_RESTRICCION.test(error.message) ? "RESTRICCION_VIOLADA" : null;
}

/** El código de un error de la base que se diagnostica (BASE_NO_DISPONIBLE, BASE_OCUPADA o RESTRICCION_VIOLADA), o null. El mensaje del error nunca pasa al resultado. */
export function errorDeBase(error: unknown): ErrorEsperados | null {
  if (esBaseNoDisponible(error)) return new ErrorEsperados("BASE_NO_DISPONIBLE");
  const codigo = codigoPorSqlstate(error);
  return codigo === null ? null : new ErrorEsperados(codigo);
}

/** Lo que sube de un recálculo: un `ErrorEsperados` se conserva; un error de la base que se diagnostica, su código; cualquier otro, ERROR_INTERNO. Nunca su mensaje ni su causa. */
export function comoErrorEsperados(error: unknown): ErrorEsperados {
  if (error instanceof ErrorEsperados) return error;
  return errorDeBase(error) ?? new ErrorEsperados(CODIGO_ERROR_INTERNO);
}
