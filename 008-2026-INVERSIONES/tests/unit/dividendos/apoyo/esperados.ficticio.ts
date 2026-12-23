// Apoyo de las pruebas de la pantalla de los movimientos esperados (INV-SPEC-18 · F4, fase ROJO). No es una prueba (no termina en .test.ts). SOLO datos ficticios.
// Contiene: la carga de módulos que aún no existen (con un fallo claro, sin que tsc ni vite los resuelvan), el acceso a los textos NUEVOS por nombre (para
// que afinarlos no rompa nada), las fábricas de esperados unidos a su decreto, un recorrido que detecta lo que no es texto (Date, bigint, Decimal) y una base
// falsa de solo lectura que contesta `findMany` con filas inventadas y deja anotado el orden de las consultas.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Prisma } from "@prisma/client";
import { vi } from "vitest";
import { claveDeEsperado, type EsperadoGuardado } from "@/esperados/planificar";
import * as TEXTOS from "@/esperados/textos";
import { etiquetaProvisional, PROVISIONAL_SIN_TRM, RETENCION_POR_CONFIRMAR } from "@/esperados/textos";
import type { DecretoDeEsperado } from "@/esperados/tipos";
import { D, dia, F, decreto, esperado } from "../../esperados/apoyo";

// fileURLToPath y no `new URL(...).pathname`: en jsdom la clase URL es otra y su ruta no sirve para leer archivos.
export const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
export const SRC = join(RAIZ, "src");

// ───────────── Los módulos que aún no existen ─────────────

/** Carga un módulo de src que la fase VERDE crea. Si no existe, el fallo lo dice con todas sus letras. El especificador va en una variable: ni tsc ni vite lo resuelven antes de tiempo. */
export async function cargarModulo<T>(rutaEnSrc: string, especificador: string): Promise<T> {
  if (!existsSync(join(SRC, rutaEnSrc))) throw new Error(`F4 rojo: src/${rutaEnSrc} aún no existe (lo crea la fase verde).`);
  return (await import(/* @vite-ignore */ especificador)) as T;
}

/** El texto de un archivo de src; si no existe, el mismo fallo claro. */
export function fuenteDe(rutaEnSrc: string): string {
  const ruta = join(SRC, rutaEnSrc);
  if (!existsSync(ruta)) throw new Error(`F4 rojo: src/${rutaEnSrc} aún no existe (lo crea la fase verde).`);
  return readFileSync(ruta, "utf8");
}

// ───────────── Los textos nuevos, por nombre ─────────────

const TODOS = TEXTOS as unknown as Record<string, unknown>;

/** Un texto de src/esperados/textos.ts que debe existir (nunca se copia su frase: se importa). */
export function textoNuevo(nombre: string): string {
  const v = TODOS[nombre];
  if (typeof v !== "string") throw new Error(`F4 rojo: «${nombre}» aún no existe como texto en src/esperados/textos.ts`);
  return v;
}

/** Una función de texto de src/esperados/textos.ts que debe existir. */
export function funcionNueva<A extends readonly unknown[]>(nombre: string): (...a: A) => string {
  const f = TODOS[nombre];
  if (typeof f !== "function") throw new Error(`F4 rojo: «${nombre}» aún no existe como función en src/esperados/textos.ts`);
  return f as (...a: A) => string;
}

export const TEXTOS_NUEVOS = [
  "NOTA_NO_ES_CAJA", "NOTA_DOS_CIFRAS", "NOTA_HOJA_DOS_CIFRAS", "ACCIONES_PUEDEN_CAMBIAR", "RETENCION_POR_DEFECTO_NOTA", "VER_DETALLE_ESPERADOS", "ESPERADOS_VACIO",
  "ESPERADOS_ERROR", "ETIQUETA_VENCIDO", "ETIQUETA_ESPERADO_HOJA",
] as const;
export const FUNCIONES_NUEVAS = ["avisoDescartados", "avisoPorRevisar", "etiquetaConvertido", "etiquetaCalculado"] as const;

// ───────────── Esperados unidos a su decreto ─────────────

export const HOY = F.hoy;
export const CALCULADO_EN = new Date("2028-03-16T15:00:00Z");
/** El motivo de un descarte es solo un código: aquí, opaco. */
export type MotivoOpaco = string;

export type EsperadoGuardadoF4 = EsperadoGuardado & { readonly calculadoEn: Date };
export interface UnidoF4 {
  readonly esperado: EsperadoGuardadoF4;
  readonly decreto: DecretoDeEsperado;
  readonly vencido: boolean;
}
export interface ResultadoUnionF4 {
  readonly unidos: readonly UnidoF4[];
  readonly descartados: readonly MotivoOpaco[];
  readonly porRevisar: number;
}

const FECHA_PAGO_FUTURA = dia("2028-04-14");

/**
 * Un esperado vigente tal como lo entrega `leerEsperados` (con `calculadoEn`), sin vencer: SIN_DATO de retención, en pesos, 100 acciones. Su `clave` es la REAL de su clave natural
 * (la unión descarta una clave que no corresponda a sus campos), salvo que se pida otra.
 */
export function guardado(c: Partial<EsperadoGuardadoF4> = {}): EsperadoGuardadoF4 {
  const base = {
    ...esperado({ fechaPago: FECHA_PAGO_FUTURA, valorPorAccion: D("17.5"), bruto: D("1750"), brutoCop: D("1750.00"), netoCop: D("1750.00"), etiquetas: [RETENCION_POR_CONFIRMAR] }),
    version: 1,
    calculadoEn: CALCULADO_EN,
    ...c,
  };
  const clave = c.clave ?? claveDeEsperado({ instrumentoId: base.instrumentoId, tipoDividendo: base.tipoDividendo, fechaAnuncio: base.fechaAnuncio, cuota: base.cuota });
  return { ...base, clave };
}

/** El esperado unido a su decreto vigente (coherente con él). `vencido` sale de la fecha de pago, como lo dice la lectura. */
export function unido(e: Partial<EsperadoGuardadoF4> = {}, d: Partial<DecretoDeEsperado> = {}): UnidoF4 {
  const g = guardado(e);
  const dec = decreto({
    id: g.decretoId, instrumentoId: g.instrumentoId, tipo: g.tipoDividendo, cuota: g.cuota, fechaAnuncio: g.fechaAnuncio, valorPorAccion: g.valorPorAccion,
    moneda: g.monedaDecreto, fechaEx: g.fechaDerecho, fechaPago: g.fechaPago, version: g.decretoVersion, ...d,
  });
  return { esperado: g, decreto: dec, vencido: g.fechaPago.getTime() < HOY.getTime() };
}

export const resultado = (unidos: readonly UnidoF4[], descartados: readonly MotivoOpaco[] = [], porRevisar = 0): ResultadoUnionF4 => ({ unidos, descartados, porRevisar });

/** Retención APRENDIDA en pesos: bruto 1750,00; retención 140,00; neto 1610,00. */
export const aprendidaEnPesos = (c: Partial<EsperadoGuardadoF4> = {}): Partial<EsperadoGuardadoF4> => ({
  retencionOrigen: "APRENDIDA", retencionTasa: D("0.08"), retencionCop: D("140.00"), netoCop: D("1610.00"), etiquetas: [], ...c,
});
/** Retención POR_DEFECTO en pesos: bruto 1750,00; retención 122,50; neto 1627,50. */
export const porDefectoEnPesos = (c: Partial<EsperadoGuardadoF4> = {}): Partial<EsperadoGuardadoF4> => ({
  retencionOrigen: "POR_DEFECTO", retencionTasa: D("0.07"), retencionCop: D("122.50"), netoCop: D("1627.50"), etiquetas: [], ...c,
});
/** USD con la TRM de un día anterior al pago (provisional): bruto US$ 25; en pesos 100.012,50. */
export const usdProvisional = (c: Partial<EsperadoGuardadoF4> = {}): Partial<EsperadoGuardadoF4> => ({
  monedaDecreto: "USD", valorPorAccion: D("0.25"), bruto: D("25"), brutoCop: D("100012.50"), netoCop: D("100012.50"), retencionCop: null, trmValor: D("4000.5"),
  trmDesde: dia("2028-03-15"), provisional: true, etiquetas: [etiquetaProvisional(dia("2028-03-15")), RETENCION_POR_CONFIRMAR], ...c,
});
/** USD sin ninguna TRM: bruto US$ 25 y ningún monto en pesos. */
export const usdSinTrm = (c: Partial<EsperadoGuardadoF4> = {}): Partial<EsperadoGuardadoF4> => ({
  monedaDecreto: "USD", valorPorAccion: D("0.25"), bruto: D("25"), brutoCop: null, netoCop: null, retencionCop: null, trmValor: null, trmDesde: null, provisional: true,
  etiquetas: [PROVISIONAL_SIN_TRM, RETENCION_POR_CONFIRMAR], ...c,
});

// ───────────── Lo que no es texto ─────────────

/** Las rutas de todo lo que NO es texto, número, booleano, nulo, lista u objeto plano (Date, bigint, Decimal, función, undefined). La vista viaja como texto. */
export function noEsTexto(valor: unknown, ruta = "vista"): string[] {
  if (valor === null || typeof valor === "string" || typeof valor === "number" || typeof valor === "boolean") return [];
  if (typeof valor === "bigint" || typeof valor === "function" || valor === undefined) return [`${ruta}: ${typeof valor}`];
  if (valor instanceof Date) return [`${ruta}: Date`];
  if (Prisma.Decimal.isDecimal(valor)) return [`${ruta}: Decimal`];
  if (Array.isArray(valor)) return valor.flatMap((v, i) => noEsTexto(v, `${ruta}[${i}]`));
  const proto = Object.getPrototypeOf(valor) as unknown;
  if (proto !== Object.prototype && proto !== null) return [`${ruta}: ${(valor as object).constructor?.name ?? "objeto no plano"}`];
  return Object.entries(valor as Record<string, unknown>).flatMap(([k, v]) => noEsTexto(v, `${ruta}.${k}`));
}

/** Todos los textos (valores de tipo string) de un objeto, a cualquier profundidad. */
export function textosDe(valor: unknown): string[] {
  if (typeof valor === "string") return [valor];
  if (Array.isArray(valor)) return valor.flatMap(textosDe);
  if (valor !== null && typeof valor === "object") return Object.values(valor as Record<string, unknown>).flatMap(textosDe);
  return [];
}

// ───────────── Una base falsa, de solo lectura ─────────────

type Fila = Record<string, unknown>;

function cumple(fila: Fila, where: Fila | undefined): boolean {
  if (where === undefined) return true;
  return Object.entries(where).every(([campo, cond]) => {
    const v = fila[campo];
    if (cond === null) return v === null || v === undefined;
    if (cond instanceof Date) return v instanceof Date && v.getTime() === cond.getTime();
    if (typeof cond !== "object") return v === cond;
    const c = cond as Fila;
    if (Array.isArray(c["in"])) return (c["in"] as unknown[]).includes(v);
    if ("not" in c) return v !== c["not"];
    return true; // operadores de rango y demás: la base falsa no los evalúa
  });
}

export interface FilasFalsas {
  readonly esperados?: readonly object[];
  readonly decretos?: readonly object[];
  readonly instrumentos?: readonly object[];
  /** Si viene, la lectura de los esperados falla con este error. */
  readonly fallaEsperados?: Error;
}

/** La fila de la tabla (sin las etiquetas, que no se guardan) de un esperado leído. */
export const filaDeBase = (g: EsperadoGuardadoF4): Fila => {
  const { etiquetas: _etiquetas, ...fila } = g;
  return fila;
};

/** Una base que solo contesta `findMany` de movimientoEsperado, dividendoDecretado e instrumento; cualquier otra consulta, o escribir, lanza. Cada `findMany` es un vi.fn (su orden de llamada es global). */
export function baseFalsa(f: FilasFalsas = {}) {
  const consultar = (filas: readonly Fila[], falla?: Error) =>
    vi.fn(async (args?: { where?: Fila }): Promise<Fila[]> => {
      if (falla !== undefined) throw falla;
      return filas.filter((x) => cumple(x, args?.where)).map((x) => ({ ...x }));
    });
  const modelos = {
    movimientoEsperado: { findMany: consultar((f.esperados ?? []) as readonly Fila[], f.fallaEsperados) },
    dividendoDecretado: { findMany: consultar((f.decretos ?? []) as readonly Fila[]) },
    instrumento: { findMany: consultar((f.instrumentos ?? []) as readonly Fila[]) },
  };
  const db = new Proxy(modelos as Record<string, unknown>, {
    get: (m, prop) => {
      if (typeof prop === "string" && prop in m) return m[prop];
      if (typeof prop === "symbol" || prop === "then") return undefined;
      return new Proxy({}, { get: (_o, metodo) => () => { throw new Error(`consulta inesperada: db.${prop}.${String(metodo)}`); } });
    },
  }) as never;
  const llamadas = () => Object.values(modelos).reduce((s, m) => s + m.findMany.mock.calls.length, 0);
  return { db, modelos, llamadas };
}
