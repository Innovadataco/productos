import { leerEntorno } from "@/config/entorno";
import { evaluarSalud } from "@/salud/salud";

export const dynamic = "force-dynamic";

/** GET /api/salud · pública, sin caché. Sirve para verificar despliegues. */
export async function GET(): Promise<Response> {
  const { version } = leerEntorno(process.env);
  return Response.json(evaluarSalud(version), { status: 200, headers: { "Cache-Control": "no-store" } });
}
