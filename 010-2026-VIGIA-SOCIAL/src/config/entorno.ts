/**
 * Configuración de arranque de 010 desde variables de entorno (ADR_004): base de datos (llega en el PR 2) > variable de
 * entorno > valor por omisión documentado aquí. La usan la web y el agente.
 */

/** Puerto local de la web (VIGIA_PUERTO). 008 usa 5008 y el mapa de puertos (ADR_002) reserva otros. */
export const PUERTO_OMISION = 5011;
/** Nivel mínimo de registro (VIGIA_NIVEL_LOG). */
export const NIVEL_LOG_OMISION = "info";
/** Versión que reporta /api/salud (APP_VERSION); en producción, el hash del commit. */
export const VERSION_OMISION = "local";

export const NIVELES_LOG = ["debug", "info", "warn", "error"] as const;
export type NivelLog = (typeof NIVELES_LOG)[number];

export interface Entorno {
  readonly puerto: number;
  readonly nivelLog: NivelLog;
  readonly version: string;
}

const PUERTO_MAXIMO = 65535;

function leerPuerto(valor: string | undefined): number {
  if (!valor) return PUERTO_OMISION;
  const puerto = /^\d+$/.test(valor) ? Number(valor) : Number.NaN;
  if (puerto >= 1 && puerto <= PUERTO_MAXIMO) return puerto;
  throw new Error(`VIGIA_PUERTO inválido: debe ser un entero entre 1 y ${PUERTO_MAXIMO}`);
}

function esNivelLog(valor: string): valor is NivelLog {
  return (NIVELES_LOG as readonly string[]).includes(valor);
}

function leerNivelLog(valor: string | undefined): NivelLog {
  if (!valor) return NIVEL_LOG_OMISION;
  if (esNivelLog(valor)) return valor;
  throw new Error(`VIGIA_NIVEL_LOG inválido: debe ser uno de ${NIVELES_LOG.join(", ")}`);
}

/** Lee y valida el entorno. Lanza un error que nombra la variable, sin volcar valores del entorno. */
export function leerEntorno(env: Record<string, string | undefined>): Entorno {
  return Object.freeze({
    puerto: leerPuerto(env.VIGIA_PUERTO),
    nivelLog: leerNivelLog(env.VIGIA_NIVEL_LOG),
    version: env.APP_VERSION || VERSION_OMISION,
  });
}
