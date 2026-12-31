/** Tipos de lo que las pruebas importan de preparar-base.mjs. */
export function motivoNoDesechable(sesion: string | undefined, bases: readonly string[]): string | null;
export const ROLES: ReadonlyArray<{ readonly rol: string; readonly variable: string; readonly omision: string }>;
export function urlCon(url: URL, cambios?: { base?: string; usuario?: string; clave?: string }): string;
export function prepararBase(destino: { url: URL; nombre: string; claves: ReadonlyMap<string, string> }): Promise<void>;
export function avisoDeMembresia(fila: { rol: string; miembro: string }): string;
