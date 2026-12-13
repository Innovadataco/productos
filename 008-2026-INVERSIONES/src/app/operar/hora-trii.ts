/**
 * E3' · T6 · la hora de trii que se prellena en el formulario: la hora de Bogotá (UTC−5, sin horario de verano) como «HH:MM», la forma que acepta `leerPunta`. Puro y sin imports
 * (el cliente solo importa hojas: cliente-imports.candado); el desfase es el mismo de src/precios/horario.ts.
 */
const DESFASE_BOGOTA_MS = 5 * 60 * 60 * 1000;
const dos = (n: number): string => String(n).padStart(2, "0");

export function horaDeTrii(ahora: Date): string {
  const local = new Date(ahora.getTime() - DESFASE_BOGOTA_MS);
  return `${dos(local.getUTCHours())}:${dos(local.getUTCMinutes())}`;
}
