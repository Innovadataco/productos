/**
 * Lo común de las rutas de escritura del área de edición (fase B, PR-B), fuera del guardián (que va en cada handler,
 * con su forma exacta: tests/unit/auth/escrituras.candado.test.ts):
 * - CSRF: el Origin de la lista (src/auth/origen.ts), antes de mirar la sesión; sin APP_ORIGEN en producción, 503.
 * - Cuerpo: JSON y acotado (se lee en trozos y se corta al pasar el tope, src/auth/cuerpo.ts).
 * - Errores: cada código del dominio con su estado HTTP; el cuerpo lleva un mensaje genérico, el código y los campos,
 *   nunca un valor. Cualquier otro error, 500 genérico; al registro, solo el nombre del error y el código de Prisma
 *   (el mensaje o el `meta` de Prisma pueden traer valores reales).
 * Todas las respuestas, sin caché.
 */
import { Prisma } from "@prisma/client";
import { textoAcotado } from "@/auth/cuerpo";
import { origenValido, origenesPermitidos } from "@/auth/origen";
import { MENSAJE_SOLO_LECTURA, respuestaJson } from "@/auth/respuestas";
import { ErrorPlan, type ErrorCampo } from "../errores";

export const MENSAJE_SOLICITUD = "Solicitud inválida.";
export const MENSAJE_INVALIDO = "Revise los datos marcados.";
export const MENSAJE_CONFLICTO = "Lo que intenta guardar cambió mientras editaba. Vuelva a cargar la página.";
export const MENSAJE_FALLO = "No se pudo guardar. Intente de nuevo.";
export const MENSAJE_NO_EXISTE = "Lo que eligió ya no existe. Vuelva a cargar la página.";

/**
 * Los códigos del dominio que no son un 400: lo elegido ya no existe (404: otra pestaña o una carga lo cambió), el
 * estado cambió mientras se editaba (409) o quien escribe no es el dueño (403; el guardián ya lo frena antes). Todo
 * otro código del dominio es un dato que no cabe: 400.
 */
export const ESTADO_POR_CODIGO: Readonly<Record<string, number>> = {
  DECISION_INEXISTENTE: 404,
  ORDEN_INEXISTENTE: 404,
  REGLA_INEXISTENTE: 404,
  INSTRUMENTO_INEXISTENTE: 404,
  PLAN_CAMBIO: 409,
  PLAN_PROGRAMADO: 409,
  VIGENCIA_RETROCEDE: 409,
  DECISION_YA_REEMPLAZADA: 409,
  ENLACE_YA_REEMPLAZADO: 409,
  ORDEN_YA_ENLAZADA: 409,
  YA_ENLAZADA_A_ESA_DECISION: 409,
  AUTOR_NO_AUTORIZADO: 403,
};

const MENSAJE_POR_ESTADO: Readonly<Record<number, string>> = { 400: MENSAJE_INVALIDO, 403: MENSAJE_SOLO_LECTURA, 404: MENSAJE_NO_EXISTE, 409: MENSAJE_CONFLICTO };

/** Los códigos del dominio que no traen su campo, con el campo que señalan (para marcarlo en el formulario). */
const CAMPO_POR_CODIGO: Readonly<Record<string, string>> = { SIN_PLAN: "fechaDecision" };

function camposDe(error: ErrorPlan): readonly ErrorCampo[] {
  if (error.errores.length > 0) return error.errores;
  const campo = CAMPO_POR_CODIGO[error.codigo];
  return campo ? [{ campo, codigo: error.codigo }] : [];
}

/** El Origin no es de la lista (403) o falta la configuración en producción (503); null si pasa. */
export function origenRechazado(pedido: Request): Response | null {
  let permitidos: readonly string[];
  try {
    permitidos = origenesPermitidos(process.env);
  } catch {
    return respuestaJson({ error: "Configuración incompleta" }, 503);
  }
  return origenValido(pedido.method, pedido.headers, permitidos) ? null : respuestaJson({ error: "Origen no permitido" }, 403);
}

/** El cuerpo como JSON: solo con content-type JSON y hasta `maxBytes`; si no, `{ ok: false }`. */
export async function leerCuerpoJson(pedido: Request, maxBytes: number): Promise<{ readonly ok: true; readonly valor: unknown } | { readonly ok: false }> {
  if (!(pedido.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) return { ok: false };
  const texto = await textoAcotado(pedido, maxBytes);
  if (texto === null) return { ok: false };
  try {
    return { ok: true, valor: JSON.parse(texto) as unknown };
  } catch {
    return { ok: false };
  }
}

export const respuestaSolicitudInvalida = (): Response => respuestaJson({ error: MENSAJE_SOLICITUD }, 400);

export const respuestaInvalida = (campos: readonly ErrorCampo[]): Response =>
  respuestaJson({ error: MENSAJE_INVALIDO, codigo: "DATOS_INVALIDOS", campos }, 400);

export const respuestaCreada = (cuerpo: unknown): Response => respuestaJson(cuerpo, 201);

/** El nombre del error y, si es de Prisma, su código: nunca el mensaje. */
function huella(error: unknown): string {
  if (error instanceof Prisma.PrismaClientKnownRequestError) return `${error.name} ${error.code}`;
  return error instanceof Error ? error.name : "desconocido";
}

export function respuestaDeError(error: unknown, contexto: string): Response {
  if (error instanceof ErrorPlan) {
    const estado = ESTADO_POR_CODIGO[error.codigo] ?? 400;
    return respuestaJson({ error: MENSAJE_POR_ESTADO[estado], codigo: error.codigo, campos: camposDe(error) }, estado);
  }
  console.error(`[edicion:${contexto}] no se pudo guardar (${huella(error)})`);
  return respuestaJson({ error: MENSAJE_FALLO }, 500);
}
