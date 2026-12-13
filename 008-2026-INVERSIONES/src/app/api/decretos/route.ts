import { exigirDuenoApi } from "@/auth/sesion";
import { respuestaJson } from "@/auth/respuestas";
import { leerPedidoDecretos, MAX_CUERPO_DECRETOS } from "@/app/edicion/decretos/pedido-decretos";
import { registrarDecreto, type ResultadoRegistrar } from "@/datos-oficiales/decretos/registrar";
import { db } from "@/lib/db";
import { leerCuerpoJson, MENSAJE_CONFLICTO, MENSAJE_INVALIDO, origenRechazado, respuestaCreada, respuestaDeError, respuestaInvalida, respuestaSolicitudInvalida } from "@/plan/edicion/http";

export const dynamic = "force-dynamic";

/** El resultado del camino único como respuesta: 201 guardó · 200 no había nada que cambiar · 422 un dato no cumple · 409 otra pestaña se adelantó. */
function respuestaDe(r: ResultadoRegistrar): Response {
  if (r.estado === "INVALIDO") return respuestaJson({ error: MENSAJE_INVALIDO, codigo: "DATOS_INVALIDOS", campos: r.campos }, 422);
  if (r.estado === "CONFLICTO") return respuestaJson({ error: MENSAJE_CONFLICTO, codigo: r.codigo, campos: [] }, 409);
  const cuerpo = { estado: r.estado, conteos: r.conteos };
  return r.estado === "APLICADO" ? respuestaCreada(cuerpo) : respuestaJson(cuerpo, 200);
}

/**
 * POST /api/decretos · un decreto de dividendo (de 1 a 12 cuotas) como versión nueva, solo del dueño, con la protección de
 * /api/alertas/umbrales: Origin de la lista (CSRF) → guardián del dueño (la familia, 403) → cuerpo JSON acotado con claves
 * exactas → las reglas del CSV (src/datos-oficiales/decretos/formulario.ts) → el camino único (guardar.ts) contra la versión
 * que vio cada cuota (409 si otra pestaña se adelantó). El autor sale de la sesión, nunca del cuerpo. Sin caché; errores
 * genéricos, sin valores.
 */
export async function POST(pedido: Request): Promise<Response> {
  const rechazo = origenRechazado(pedido);
  if (rechazo) return rechazo;
  try {
    const sesion = await exigirDuenoApi(pedido);
    if (!sesion.ok) return sesion.respuesta;
    const cuerpo = await leerCuerpoJson(pedido, MAX_CUERPO_DECRETOS);
    if (!cuerpo.ok) return respuestaSolicitudInvalida();
    const leido = leerPedidoDecretos(cuerpo.valor);
    if (!leido.ok) return respuestaInvalida(leido.errores);
    return respuestaDe(await registrarDecreto(db, leido.pedido, { autorId: sesion.usuario.id }));
  } catch (error) {
    return respuestaDeError(error, "decretos");
  }
}
