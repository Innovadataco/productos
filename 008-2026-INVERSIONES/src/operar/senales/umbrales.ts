/**
 * Umbrales de las señales del simulador de /operar (D-039 F1): el lector de la versión vigente y los rangos con los que se validan.
 *
 * Los umbrales NO son constantes del código: viven en la tabla umbral_senal_version (versionada, de solo inserción, sembrada con la v1 por
 * su migración). Sin ninguna fila, `leerUmbralesSenales` devuelve null y las señales 1, 2, 5 y 7 salen SIN_DATO «SIN_UMBRALES» (GATE #3): aquí no hay valores por omisión.
 * A6: la fila que sale de `leerUmbralesSenales` va marcada en un WeakSet privado de este módulo; `esFilaDeUmbrales` es lo único que se exporta de la marca.
 * Límite de la garantía: la marca prueba que la fila PASÓ por el lector, no que VINO de la tabla. `leerUmbralesSenales` acepta cualquier objeto con la forma de
 * `umbralSenalVersion`: un doble de `findFirst` marca cualquier valor. Solo código en proceso puede hacerlo (nada que llegue del dueño ni de la red).
 * `RANGOS_UMBRALES_SENALES` va en el código solo para validar lo que se edita (F6); repite los CHECK de las migraciones *_umbrales_senales y *_umbrales_senales_banda_tolerancia (20261209140000, la tolerancia)
 * (prueba espejo: tests/unit/operar/senales/umbrales-esquema.test.ts).
 */
import type { Prisma, PrismaClient } from "@prisma/client";

export type CampoUmbralSenal = "dividendoDiasAviso" | "comisionPctAviso" | "historiaDistanciaPctAviso" | "puntasDiferenciaPctAviso" | "puntasBandaPct" | "puntasBandaToleranciaPct";

export const RANGOS_UMBRALES_SENALES: Readonly<Record<CampoUmbralSenal, { readonly min: number; readonly max: number; readonly entero: boolean }>> = Object.freeze({
  dividendoDiasAviso: Object.freeze({ min: 1, max: 60, entero: true }),
  comisionPctAviso: Object.freeze({ min: 0.1, max: 5, entero: false }),
  historiaDistanciaPctAviso: Object.freeze({ min: 1, max: 50, entero: false }),
  puntasDiferenciaPctAviso: Object.freeze({ min: 0.1, max: 20, entero: false }),
  puntasBandaPct: Object.freeze({ min: 1, max: 50, entero: false }),
  // La tolerancia de «coinciden» de la banda (GATE 1 #4, PROVISIONAL): el valor lo da la tabla, nunca el código; aquí solo su rango.
  puntasBandaToleranciaPct: Object.freeze({ min: 0, max: 1, entero: false }),
});

/** Los seis umbrales de una versión. */
export type ValoresUmbralesSenales = { readonly [C in CampoUmbralSenal]: number };

/** Qué versión de umbrales se usó: su id y su número. Es lo que la fila guardada cita (`versiones.umbrales` de la v6), sin los valores. */
export interface RefUmbralesSenales {
  readonly id: string;
  readonly version: number;
}

/** Una versión de umbrales leída de la base: su id (para guardarlo con la señal) y su número, con los seis valores. */
export interface UmbralesSenales extends ValoresUmbralesSenales, RefUmbralesSenales {}

export type LectorUmbralesSenales = Pick<PrismaClient, "umbralSenalVersion">;

/** Las filas que armó `aUmbrales`. Privado: no se exporta el marcador, solo el chequeo. */
const FILAS_DEL_LECTOR = new WeakSet<object>();

const SELECCION = {
  id: true, version: true, dividendoDiasAviso: true, comisionPctAviso: true, historiaDistanciaPctAviso: true, puntasDiferenciaPctAviso: true, puntasBandaPct: true, puntasBandaToleranciaPct: true,
} as const;

type FilaUmbral = Prisma.UmbralSenalVersionGetPayload<{ select: typeof SELECCION }>;

/**
 * Convierte la fila de la base (DECIMAL(5,2)) a number. Para esos valores la conversión no pierde nada, pero un `number` NO sirve para comparar en float
 * contra un porcentaje calculado: el borde (p. ej. exactamente 1,10 %) se inclina. Quien lo use compara con Decimal: new Decimal(String(umbral)),
 * nunca `pct >= umbral` en float.
 */
const aUmbrales = (f: FilaUmbral): UmbralesSenales => {
  const fila: UmbralesSenales = Object.freeze({
    id: f.id,
    version: f.version,
    dividendoDiasAviso: f.dividendoDiasAviso,
    comisionPctAviso: f.comisionPctAviso.toNumber(),
    historiaDistanciaPctAviso: f.historiaDistanciaPctAviso.toNumber(),
    puntasDiferenciaPctAviso: f.puntasDiferenciaPctAviso.toNumber(),
    puntasBandaPct: f.puntasBandaPct.toNumber(),
    puntasBandaToleranciaPct: f.puntasBandaToleranciaPct.toNumber(),
  });
  FILAS_DEL_LECTOR.add(fila);
  return fila;
};

/** ¿Esta fila salió de `leerUmbralesSenales`? Un literal, un spread, un `as` o una copia por JSON no está marcado (A6). */
export const esFilaDeUmbrales = (valor: unknown): valor is UmbralesSenales => typeof valor === "object" && valor !== null && FILAS_DEL_LECTOR.has(valor);

/** La versión de mayor número, o null si no hay ninguna fila. Sin motivo ni autor. Un error de la base sube tal cual. */
export async function leerUmbralesSenales(db: LectorUmbralesSenales): Promise<UmbralesSenales | null> {
  const fila = await db.umbralSenalVersion.findFirst({ orderBy: { version: "desc" }, select: SELECCION });
  return fila === null ? null : aUmbrales(fila);
}

export type ResultadoUmbralesSenales =
  | { readonly ok: true; readonly umbrales: ValoresUmbralesSenales }
  | { readonly ok: false; readonly errores: readonly string[] };

const CAMPOS = Object.keys(RANGOS_UMBRALES_SENALES) as readonly CampoUmbralSenal[];

/** Las columnas son DECIMAL(5,2): con más decimales la base redondearía en silencio (1,005 quedaría 1,01). La tolerancia absorbe el error de float de v * 100. */
const tieneMaxDosDecimales = (v: number): boolean => Math.abs(v * 100 - Math.round(v * 100)) < 1e-9;

/** Valida una entrada COMPLETA (los seis campos, sin ninguno de más): no hay valores por omisión que rellenen lo que falte. Acumula los errores. */
export function validarUmbralesSenales(entrada: unknown): ResultadoUmbralesSenales {
  if (typeof entrada !== "object" || entrada === null || Array.isArray(entrada)) return { ok: false, errores: ["los umbrales deben ser un objeto"] };
  const crudo = entrada as Record<string, unknown>;
  const errores: string[] = [];
  // Sin repetir la clave: viene del usuario (sin límite de largo ni de contenido) y el mensaje podría pintarse o registrarse.
  if (Object.keys(crudo).some((clave) => !(CAMPOS as readonly string[]).includes(clave))) errores.push("hay umbrales desconocidos");
  const salida: Partial<Record<CampoUmbralSenal, number>> = {};
  for (const campo of CAMPOS) {
    const { min, max, entero } = RANGOS_UMBRALES_SENALES[campo];
    const v = crudo[campo];
    if (v === undefined) errores.push(`${campo}: falta`);
    else if (typeof v !== "number" || !Number.isFinite(v)) errores.push(`${campo}: debe ser un número`);
    else if (v < min || v > max) errores.push(`${campo}: debe estar entre ${min} y ${max}`);
    else if (entero && !Number.isInteger(v)) errores.push(`${campo}: debe ser un entero`);
    else if (!tieneMaxDosDecimales(v)) errores.push(`${campo}: máximo 2 decimales`);
    else salida[campo] = v;
  }
  return errores.length > 0 ? { ok: false, errores } : { ok: true, umbrales: salida as ValoresUmbralesSenales };
}
