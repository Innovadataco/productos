import "server-only";
/**
 * Una versión NUEVA de los umbrales de las señales del simulador (D-039 F6), contra la última que vio el formulario: si otra entró en medio (también si dos llegan a
 * la vez y chocan en la versión única o en el disparador de la secuencia), UMBRAL_CAMBIO sin escribir nada. El autor sale de la sesión (lo pasa la ruta), nunca del
 * cuerpo. La hora la pone la base. Nada se edita: la nueva reemplaza a la vigente y la anterior queda en la historia. Corre como inv_app (INSERT por columna, sin
 * "creadaEn": el `id` lo da `@default(cuid())` y el instante, la base). Es el ÚNICO módulo que escribe los umbrales de las señales.
 */
import { Prisma, type PrismaClient } from "@prisma/client";
import type { ValoresUmbralesSenales } from "@/operar/senales/umbrales";
import { ErrorUmbralSenal } from "./errores";

export interface EntradaUmbralesSenales {
  readonly umbrales: ValoresUmbralesSenales;
  readonly motivo: string;
}

export interface OpcionesCrearUmbralSenal {
  readonly autorId: string;
  /** La última versión que vio el formulario (la v1 la siembra la migración, así que nunca es 0). */
  readonly ultimaEsperada: number;
}

/** DECIMAL(5,2): se manda como texto con 2 decimales, nunca como float. */
const decimal = (n: number): Prisma.Decimal => new Prisma.Decimal(n.toFixed(2));

const datos = (e: EntradaUmbralesSenales, version: number, autorId: string): Prisma.UmbralSenalVersionUncheckedCreateInput => ({
  version,
  dividendoDiasAviso: e.umbrales.dividendoDiasAviso,
  comisionPctAviso: decimal(e.umbrales.comisionPctAviso),
  historiaDistanciaPctAviso: decimal(e.umbrales.historiaDistanciaPctAviso),
  puntasDiferenciaPctAviso: decimal(e.umbrales.puntasDiferenciaPctAviso),
  puntasBandaPct: decimal(e.umbrales.puntasBandaPct),
  puntasBandaToleranciaPct: decimal(e.umbrales.puntasBandaToleranciaPct),
  motivo: e.motivo,
  autorId,
});

const codigoPrisma = (error: unknown): string | null => (error instanceof Prisma.PrismaClientKnownRequestError ? error.code : null);
const mensajeDe = (error: unknown): string => (error instanceof Error ? error.message : "");

/** Crea la versión siguiente a `ultimaEsperada`. Lanza ErrorUmbralSenal (UMBRAL_CAMBIO o AUTOR_INEXISTENTE); lo demás (p. ej. la CHECK, 23514) sube tal cual. */
export async function crearVersionUmbralSenal(db: Pick<PrismaClient, "umbralSenalVersion">, entrada: EntradaUmbralesSenales, opciones: OpcionesCrearUmbralSenal): Promise<{ readonly version: number }> {
  const ultima = (await db.umbralSenalVersion.findFirst({ orderBy: { version: "desc" }, select: { version: true } }))?.version ?? 0;
  if (ultima !== opciones.ultimaEsperada) throw new ErrorUmbralSenal("UMBRAL_CAMBIO");
  try {
    const creada = await db.umbralSenalVersion.create({ data: datos(entrada, ultima + 1, opciones.autorId), select: { version: true } });
    return Object.freeze({ version: creada.version });
  } catch (error) {
    if (codigoPrisma(error) === "P2002") throw new ErrorUmbralSenal("UMBRAL_CAMBIO");
    if (codigoPrisma(error) === "P2003") throw new ErrorUmbralSenal("AUTOR_INEXISTENTE");
    // Los disparadores de la base (sus mensajes no llevan valores): la versión debe ser la siguiente a la mayor (otra entró en medio) y el autor no es el dueño de la cuenta.
    if (mensajeDe(error).includes("la versión debe ser la siguiente")) throw new ErrorUmbralSenal("UMBRAL_CAMBIO");
    if (mensajeDe(error).includes("solo el dueño firma una versión de umbrales de las señales")) throw new ErrorUmbralSenal("AUTOR_INEXISTENTE");
    throw error;
  }
}
