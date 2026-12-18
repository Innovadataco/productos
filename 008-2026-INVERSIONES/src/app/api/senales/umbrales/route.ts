import { exigirDuenoApi } from "@/auth/sesion";
import { respuestaJson } from "@/auth/respuestas";
import { leerPedidoSenales, MAX_CUERPO_SENALES } from "@/app/edicion/senales/pedido-senales";
import { crearVersionUmbralSenal } from "@/app/edicion/senales/crear";
import { ErrorUmbralSenal } from "@/app/edicion/senales/errores";
import { db } from "@/lib/db";
import { leerCuerpoJson, MENSAJE_CONFLICTO, MENSAJE_FALLO, origenRechazado, respuestaCreada, respuestaInvalida, respuestaSolicitudInvalida } from "@/plan/edicion/http";

export const dynamic = "force-dynamic";

/**
 * UMBRAL_CAMBIO (otra versión en medio) marca la versión de partida (409); el autor que no existe, 403; lo demás (también una CHECK de la base, 23514, que la app no
 * debió dejar pasar), 500 genérico: el registro guarda solo el NOMBRE del error, nunca su mensaje (puede traer valores).
 */
function respuestaDeError(error: unknown): Response {
  if (error instanceof ErrorUmbralSenal && error.codigo === "UMBRAL_CAMBIO") {
    return respuestaJson({ error: MENSAJE_CONFLICTO, campos: [{ campo: "versionBase", codigo: "UMBRAL_CAMBIO" }] }, 409);
  }
  if (error instanceof ErrorUmbralSenal) return respuestaJson({ error: MENSAJE_FALLO, campos: [{ campo: "cuerpo", codigo: error.codigo }] }, 403);
  console.error(`[edicion:senales-umbrales] no se pudo guardar (${error instanceof Error ? error.name : "desconocido"})`);
  return respuestaJson({ error: MENSAJE_FALLO }, 500);
}

/**
 * POST /api/senales/umbrales · una versión NUEVA de los umbrales de las señales del simulador, solo del dueño, con la protección de /api/alertas/umbrales: Origin de
 * la lista (CSRF) → guardián del dueño (la familia, 403) → cuerpo JSON acotado → claves y rangos exactos (src/operar/senales/umbrales.ts) → `crearVersionUmbralSenal`
 * contra la última versión que vio el formulario (409 si otra entró en medio). El autor sale SIEMPRE de la sesión, nunca del cuerpo. Sin caché; errores genéricos, sin valores.
 */
export async function POST(pedido: Request): Promise<Response> {
  const rechazo = origenRechazado(pedido);
  if (rechazo) return rechazo;
  try {
    const sesion = await exigirDuenoApi(pedido);
    if (!sesion.ok) return sesion.respuesta;
    const cuerpo = await leerCuerpoJson(pedido, MAX_CUERPO_SENALES);
    if (!cuerpo.ok) return respuestaSolicitudInvalida();
    const leido = leerPedidoSenales(cuerpo.valor);
    if (!leido.ok) return respuestaInvalida(leido.errores);
    const creada = await crearVersionUmbralSenal(db, { umbrales: leido.umbrales, motivo: leido.motivo }, { autorId: sesion.usuario.id, ultimaEsperada: leido.versionBase });
    return respuestaCreada({ version: creada.version });
  } catch (error) {
    return respuestaDeError(error);
  }
}
