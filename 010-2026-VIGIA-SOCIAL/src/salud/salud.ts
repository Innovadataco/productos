/**
 * Lo que responde GET /api/salud, que es PÚBLICA: solo `estado` y `version`.
 * En esta fase no hay base de datos que probar; la comprobación llega con ella (PR 2).
 */
export interface Salud {
  readonly estado: "ok";
  readonly version: string;
}

export function evaluarSalud(version: string): Salud {
  return Object.freeze({ estado: "ok", version });
}
