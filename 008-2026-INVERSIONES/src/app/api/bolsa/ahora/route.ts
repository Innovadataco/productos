export const dynamic = "force-dynamic";

/**
 * GET /api/bolsa/ahora · la hora del servidor, para que el reloj de la bolsa del navegador se corrija (no confía en el
 * reloj del equipo). Pública (D-014): solo la hora, nada privado, sin caché. El tope del proxy por IP sigue valiendo.
 */
export function GET(): Response {
  return Response.json({ ahoraMs: Date.now() }, { headers: { "Cache-Control": "no-store" } });
}
