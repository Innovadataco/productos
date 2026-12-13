/**
 * «No se pudo leer la base» para las páginas que leen la base de 008 (tablero y conciliación).
 * Solo los fallos de Prisma se muestran así; un error de cálculo se propaga (lo atiende src/app/error.tsx).
 * Se registra solo el código: el mensaje de Prisma puede traer la URL de la base. Quien atrapa todo (el análisis, la hoja) puede traer
 * un error de cálculo (un RangeError de una validación): el registro lo dice («no se pudo calcular»), no lo culpa a la base. La pantalla la ve el dueño:
 * sin comandos (cómo levantar la base está en AGENTS.md y en el runbook).
 */
import { Prisma } from "@prisma/client";

export const esErrorDeBase = (e: unknown): boolean =>
  e instanceof Prisma.PrismaClientInitializationError ||
  e instanceof Prisma.PrismaClientKnownRequestError ||
  e instanceof Prisma.PrismaClientUnknownRequestError;

export function registrarFalloDeBase(origen: string, error: unknown): void {
  // Lo que se lanza puede ser cualquier cosa (hasta null): nunca se lee una propiedad sin mirar.
  const dato = error as { errorCode?: unknown; code?: unknown; name?: unknown } | null | undefined;
  const codigo = dato?.errorCode ?? dato?.code ?? dato?.name ?? "desconocido";
  const que = esErrorDeBase(error) ? "no se pudo leer la base" : "no se pudo calcular";
  console.error(`[${origen}] ${que} (código: ${String(codigo)})`);
}

export function SinBase() {
  return (
    <main className="wrap" style={{ paddingBlock: "48px" }}>
      <h1>No se pudo leer la base de Inversiones</h1>
      <p>Intente de nuevo en unos minutos. Si sigue pasando, avise a quien administra el sistema.</p>
    </main>
  );
}
