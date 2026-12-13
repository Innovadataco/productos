import "server-only";
/**
 * El calendario de la BVC para las pantallas que avisan el dato viejo (frente fuente-retraso: tablero y hoja de vida de /operar). Si no
 * se puede leer, la pantalla se pinta igual y el aviso no se apaga: se usa CALENDARIO_DE_RESPALDO (sin festivos ni años
 * cubiertos, así que el aviso sale aproximado). Se registra solo el nombre del error (su mensaje puede traer la URL).
 * Dentro de una transacción única (D-038) la lectura corre con `ejecutar` (su propio savepoint): un error de la base no la deja abortada y
 * `alDegradar` recibe el nombre del error para que la simulación guardada diga que el calendario se degradó.
 */
import type { PrismaClient } from "@prisma/client";
import { calendarioBvc } from "@/plan/lectura";
import { CALENDARIO_DE_RESPALDO } from "@/precios/atraso";
import type { CalendarioBvc } from "@/precios/negociacion";

export interface OpcionesCalendario {
  readonly ejecutar?: <T>(fn: () => Promise<T>) => Promise<{ readonly ok: true; readonly valor: T } | { readonly ok: false; readonly error: string }>;
  readonly alDegradar?: (error: string) => void;
}

export async function calendarioConRespaldo(db: PrismaClient, pantalla: string, opciones: OpcionesCalendario = {}): Promise<CalendarioBvc> {
  if (opciones.ejecutar !== undefined) {
    const r = await opciones.ejecutar(() => calendarioBvc(db));
    if (r.ok) return r.valor;
    console.error(`[${pantalla}] no se pudo leer el calendario de la BVC (${r.error})`);
    opciones.alDegradar?.(r.error);
    return CALENDARIO_DE_RESPALDO;
  }
  try {
    return await calendarioBvc(db);
  } catch (error) {
    console.error(`[${pantalla}] no se pudo leer el calendario de la BVC (${error instanceof Error ? error.name : "desconocido"})`);
    return CALENDARIO_DE_RESPALDO;
  }
}
