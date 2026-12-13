export const ESPERA_MS: number;
export const EDAD_AVISO_MS: number;
export const VARIABLE_DUENO: string;

export type NombreCandado = "e2e" | "integracion";

export interface OpcionesCandado {
  nombre?: NombreCandado;
  dir?: string;
  env?: Record<string, string | undefined>;
  platform?: string;
  pid?: number;
  esperaMs?: number;
  edadAvisoMs?: number;
  dormir?: (ms: number) => void;
  log?: (linea: string) => void;
  ahora?: () => number;
}
export interface Candado {
  tomado: boolean;
  soltar: () => void;
}

export function variableDueno(nombre?: NombreCandado): string;
export function rutaCandado(nombre?: NombreCandado): string;
export function motivoDeOmision(entorno: { env: Record<string, string | undefined>; platform: string }): string | null;
export function tomarCandado(opciones?: OpcionesCandado): Candado;
export function engancharCandado(opciones?: OpcionesCandado): Candado;
