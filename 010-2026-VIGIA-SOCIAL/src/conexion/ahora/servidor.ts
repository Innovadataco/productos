import "server-only";
import { registrarAveria } from "@/acceso/averias";
import { leerCookieDeSesion } from "@/acceso/cookies";
import type { PedidoDePost } from "@/acceso/pedido";
import { NO_DISPONIBLE, OCUPADO, ORIGEN_NO_PERMITIDO, PEDIDO_INVALIDO, type Rechazado } from "@/acceso/rechazos";
import { origenPermitido } from "@/acceso/origen";
import { entornoDeAcceso } from "@/acceso/tramite";
import { SesionInvalida, SesionSinCliente } from "@/db/con-sesion";
import { motivoMostrable } from "@/errores";
import { huellaDeToken } from "@/sesion/token";
import type { DatosAhora, OpcionesAgente } from "@/pantallas/contrato/ahora";
import { limpiarTexto } from "@/pantallas/ahora/pregunta";
import type { CargaAhora, CuerpoAhora, CuerpoPregunta, CuerpoSinSesion, RespuestaSugerida } from "./cuerpos";
import { DemasiadosPedidos } from "./tope";

/**
 * Lo común de las rutas de «Ahora». No importa `acceso/sesion`, que renueva la sesión: la ruta del reloj pasa por aquí y
 * no puede renovarla. Cada ruta pone su puerta a los datos (`conSesion` o `conSesionSinRenovar`).
 */

/** Tope del id de una pregunta: `tema:` y una clave corta. */
const LARGO_MAXIMO_DE_OPCION = 100;
/** La base no guarda U+0000, y ningún id lleva controles. */
const CON_CONTROLES = /\p{Cc}/u;

const contestar = (codigo: number, cuerpo: object): Response =>
  new Response(JSON.stringify(cuerpo), {
    status: codigo,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

export const rechazar = ({ codigo, cuerpo }: Rechazado): Response => contestar(codigo, cuerpo);

function limpiarDatos(datos: DatosAhora): DatosAhora {
  const { mensaje } = datos;
  // `map` conserva cuántas hay, aunque su tipo no lo diga.
  const opciones = mensaje.opciones.map((o) => ({ ...o, texto: limpiarTexto(o.texto) })) as unknown as OpcionesAgente;
  return { ...datos, mensaje: { ...mensaje, texto: limpiarTexto(mensaje.texto), opciones } };
}

/** El texto del agente nombra temas que escribió una persona: sale sin caracteres que no se ven. */
export const limpiarCarga = (carga: CargaAhora): CargaAhora =>
  carga.tipo === "datos" ? { tipo: "datos", datos: limpiarDatos(carga.datos) } : carga;

export const contestarCarga = (carga: CargaAhora): Response =>
  contestar(200, { estado: "listo", carga: limpiarCarga(carga) } satisfies CuerpoAhora);

export function contestarPregunta(sugerida: RespuestaSugerida): Response {
  if (sugerida.tipo === "no_reconocida") return contestar(200, { estado: "no_reconocida" } satisfies CuerpoPregunta);
  const { respuesta, carga } = sugerida;
  const pregunta = { ...respuesta.pregunta, texto: limpiarTexto(respuesta.pregunta.texto) };
  const limpia = { ...respuesta, pregunta, texto: limpiarTexto(respuesta.texto) };
  return contestar(200, { estado: "respondida", respuesta: limpia, carga: limpiarCarga(carga) } satisfies CuerpoPregunta);
}

/**
 * Corre `trabajo` con el token de la cookie. Sin sesión, o con una sin cliente, 401; si la persona
 * pasó su tope de pedidos, 429; cualquier otra falla, 503 y queda en el registro sin su mensaje. La cookie no se toca.
 */
export async function conToken(cookies: string | null, trabajo: (token: string) => Promise<Response>): Promise<Response> {
  const sinSesion = () => contestar(401, { estado: "sin_sesion" } satisfies CuerpoSinSesion);
  if (!entornoDeAcceso()) return rechazar(NO_DISPONIBLE);
  const token = leerCookieDeSesion(cookies);
  if (token === null || !huellaDeToken(token)) return sinSesion();
  try {
    return await trabajo(token);
  } catch (error) {
    if (error instanceof SesionInvalida || error instanceof SesionSinCliente) return sinSesion();
    if (error instanceof DemasiadosPedidos) return rechazar(OCUPADO);
    registrarAveria("ahora", motivoMostrable(error));
    return rechazar(NO_DISPONIBLE);
  }
}

/** Solo un `opcionId` corto. Una pregunta escrita se rechaza: en esta entrega no se contestan. */
export function leerOpcion({ origen, cuerpo }: PedidoDePost): { readonly opcionId: string } | Rechazado {
  if (!entornoDeAcceso()) return NO_DISPONIBLE;
  if (!origenPermitido(origen)) return ORIGEN_NO_PERMITIDO;
  if (typeof cuerpo !== "object" || cuerpo === null || Array.isArray(cuerpo)) return PEDIDO_INVALIDO;
  const { opcionId } = cuerpo as { readonly opcionId?: unknown };
  if (typeof opcionId !== "string" || opcionId === "" || opcionId.length > LARGO_MAXIMO_DE_OPCION) return PEDIDO_INVALIDO;
  if (CON_CONTROLES.test(opcionId)) return PEDIDO_INVALIDO;
  return { opcionId };
}
