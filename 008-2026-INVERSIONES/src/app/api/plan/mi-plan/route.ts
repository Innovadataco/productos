import { exigirDuenoApi } from "@/auth/sesion";
import { db } from "@/lib/db";
import { leerCuerpoJson, origenRechazado, respuestaCreada, respuestaDeError, respuestaInvalida, respuestaSolicitudInvalida } from "@/plan/edicion/http";
import { guardarMiPlan } from "@/plan/mi-plan/guardar";
import { MAX_CUERPO_MI_PLAN, leerPedidoMiPlan } from "@/plan/mi-plan/leer-pedido";

export const dynamic = "force-dynamic";

/**
 * POST /api/plan/mi-plan · «Mi plan»: guardar UNA especie, los generales o TODO el plan (una sola versión), solo del dueño. Es la única escritura de la
 * pantalla: la propuesta se calcula al leer y nunca guarda. En orden, las cuatro guardias de /api/plan/versiones: Origin de
 * la lista (CSRF) → guardián del dueño (la familia, 403) → cuerpo JSON acotado con claves exactas → `guardarMiPlan`, que
 * exige otra vez al dueño en la base, traduce la fila a reglas del plan y crea la versión nueva contra la última que vio
 * el formulario (409 PLAN_CAMBIO; 409 PLAN_PROGRAMADO si hay una versión que todavía no rige). El autor sale de la sesión.
 * Una fila «por definir» se rechaza (400); una especie de solo lectura se rechaza sola (400 ESPECIE_SOLO_TECNICO) y «Guardar todo» la deja intacta. Sin caché; errores genéricos.
 */
export async function POST(pedido: Request): Promise<Response> {
  const rechazo = origenRechazado(pedido);
  if (rechazo) return rechazo;
  try {
    const sesion = await exigirDuenoApi(pedido);
    if (!sesion.ok) return sesion.respuesta;
    const cuerpo = await leerCuerpoJson(pedido, MAX_CUERPO_MI_PLAN);
    if (!cuerpo.ok) return respuestaSolicitudInvalida();
    const leido = leerPedidoMiPlan(cuerpo.valor);
    if (!leido.ok) return respuestaInvalida(leido.errores);
    const creada = await guardarMiPlan(db, sesion.usuario.id, leido.valor);
    return respuestaCreada({ version: creada.version });
  } catch (error) {
    return respuestaDeError(error, "mi-plan");
  }
}
