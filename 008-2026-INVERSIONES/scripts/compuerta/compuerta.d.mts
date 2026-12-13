export const CPU_LIBRE_MIN: number;
export const MEM_LIBRE_MIN: number;
export const INTENTOS: number;
export const ESPERA_MS: number;

export interface Medicion {
  cpuLibre: number | null;
  memLibre: number | null;
}
export interface Decision {
  pasa: boolean;
  motivo: string;
}
export interface ResultadoEspera {
  pasa: boolean;
  mediciones: number;
}

export function leerCpuLibre(salidaTop: string): number | null;
export function leerMemoriaLibre(salidaMemoryPressure: string): number | null;
export function decidir(medicion: Medicion): Decision;
export function esperarCompuerta(opciones: {
  medir: () => Promise<Medicion> | Medicion;
  dormir?: (ms: number) => Promise<void>;
  intentos?: number;
  esperaMs?: number;
  log?: (linea: string) => void;
  ahora?: () => Date;
}): Promise<ResultadoEspera>;
export function medirSistema(): Promise<Medicion>;
export function motivoDeOmision(entorno: { env: Record<string, string | undefined>; platform: string }): string | null;
export function exigirCompuerta(opciones?: {
  env?: Record<string, string | undefined>;
  platform?: string;
  medir?: () => Promise<Medicion> | Medicion;
  dormir?: (ms: number) => Promise<void>;
  log?: (linea: string) => void;
  salir?: (codigo: number) => void;
  ahora?: () => Date;
}): Promise<void>;
export function esSuiteCompleta(argv: readonly string[]): boolean;
