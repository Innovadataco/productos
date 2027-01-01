/**
 * Canje, renovación y retiro de tokens. El código y el token de renovación sirven una sola vez: se envían
 * una vez, sin señal de cancelación, y ante la duda se dice «incierto» en vez de repetir.
 * Renovar nunca va en paralelo con la misma autorización: el bloqueo es de quien la guarda.
 */
import { exigirUrlRetorno } from "./autorizar";
import {
  ErrorXAutorizacionCaducada,
  ErrorXAutorizacionRechazada,
  ErrorXCanjeIncompleto,
  ErrorXConfiguracion,
  ErrorXLimite,
  ErrorXNoDisponible,
  ErrorXPermisosIndebidos,
  ErrorXPeticionRechazada,
  ErrorXRenovacionIncompleta,
  ErrorXResultadoIncierto,
} from "./errores";
import { decidir, esperaPedida } from "./espera";
import { resolverAjustes, type AjustesX } from "./parametros";
import { revisarPermisos, type Permiso } from "./permisos";
import { Secreto } from "./secreto";
import { enviarOAuth, type AppX, type CredencialesX, type DependenciasX, type Intento } from "./transporte";

export interface Autorizacion {
  readonly acceso: Secreto;
  readonly renovacion: Secreto;
  readonly venceEn: Date;
  readonly permisos: readonly Permiso[];
}

export interface RetiroDeToken {
  /** X contestó `revoked: true`. */
  readonly confirmado: boolean;
  /** El último estado HTTP; `null` si X no llegó a contestar. */
  readonly estado: number | null;
  /** El nombre del error de ese estado («otro» si no tiene la forma de un nombre), nunca su descripción. */
  readonly error: string | null;
  /** Al menos un intento salió hacia X (un corte por tiempo pudo llegar). */
  readonly salio: boolean;
}

/** Solo trae lo que se pidió retirar. */
export interface ResultadoRetiro {
  readonly acceso?: RetiroDeToken;
  readonly renovacion?: RetiroDeToken;
}

type Operacion = "canje" | "renovacion";
/** X no retira un token si no se le dice de qué clase es, aunque el RFC 7009 lo deje opcional. */
type Pista = "refresh_token" | "access_token";
type Tokens = { readonly acceso?: Secreto; readonly renovacion?: Secreto };

// Un año de sobra: un número mayor daría una fecha sin sentido.
const VIDA_MAXIMA_S = 31_536_000;
/** Escrito en JSON. Los de X son de unos cientos; con dos así, el sobre cabe en el tope de la base (0047). */
export const LARGO_MAXIMO_TOKEN_BYTES = 4_096;

const cabe = (token: Secreto): boolean =>
  Buffer.byteLength(JSON.stringify(token.revelar())) - 2 <= LARGO_MAXIMO_TOKEN_BYTES;

const SIN_RESPUESTA: RetiroDeToken = Object.freeze({ confirmado: false, estado: null, error: null, salio: false });
const NOMBRE_DE_ERROR = /^[a-z_]{1,40}$/;

function nombreDelError(cuerpo: unknown): string {
  const error = (cuerpo as { error?: unknown } | null | undefined)?.error;
  return typeof error === "string" && NOMBRE_DE_ERROR.test(error) ? error : "otro";
}

/** Solo cuenta lo que X dice con todas las letras: un 2xx ilegible o sin el campo es «no se sabe». */
function trasIntento(antes: RetiroDeToken, i: Intento): RetiroDeToken {
  if (i.clase === "no_salio") return antes;
  if (i.clase === "incierto") return { ...antes, salio: true };
  const { estado } = i;
  if (i.clase === "ilegible") return { confirmado: false, estado, error: null, salio: true };
  if (estado >= 300) return { confirmado: false, estado, error: nombreDelError(i.cuerpo), salio: true };
  const confirmado = (i.cuerpo as { revoked?: unknown } | null | undefined)?.revoked === true;
  return { confirmado, estado, error: null, salio: true };
}

/** Nunca lanza: un fallo aquí no puede dejar sin intentar el otro token ni tapar el error de quien llama. */
async function retirarUno(
  app: CredencialesX,
  token: Secreto,
  pista: Pista,
  d: DependenciasX,
  a: AjustesX,
): Promise<RetiroDeToken> {
  const cuerpo = new URLSearchParams({ token: token.revelar(), token_type_hint: pista });
  let r = SIN_RESPUESTA;
  try {
    for (let numero = 1; ; numero += 1) {
      const intento = await enviarOAuth(d, "/2/oauth2/revoke", cuerpo, app, a);
      r = trasIntento(r, intento);
      if (intento.clase === "ilegible" || (intento.clase === "respuesta" && intento.estado < 300)) break;
      const decision = decidir(intento, numero, d.ahora(), d.azar(), a);
      if (decision.accion === "fallar") break;
      await d.esperar(decision.esperaMs);
    }
  } catch {
    // Queda lo último que se supo.
  }
  return Object.freeze(r);
}

/** La renovación va primero: es la que dura meses. Se intenta cada uno aunque falle el otro. */
export async function retirar(
  app: CredencialesX,
  tokens: Tokens,
  d: DependenciasX,
  ajustes?: Partial<AjustesX>,
): Promise<ResultadoRetiro> {
  const a = resolverAjustes(ajustes);
  const renovacion = tokens.renovacion && (await retirarUno(app, tokens.renovacion, "refresh_token", d, a));
  const acceso = tokens.acceso && (await retirarUno(app, tokens.acceso, "access_token", d, a));
  return Object.freeze({ ...(renovacion && { renovacion }), ...(acceso && { acceso }) });
}

/** `true` solo si había algo que retirar y X confirmó todo. */
export function confirmoTodo({ renovacion, acceso }: ResultadoRetiro): boolean {
  const pedidos = [renovacion, acceso].filter((r) => r !== undefined);
  return pedidos.length > 0 && pedidos.every((r) => r.confirmado);
}

const retirarLlegados = async (app: CredencialesX, t: Tokens, d: DependenciasX, a: AjustesX): Promise<boolean> =>
  confirmoTodo(await retirar(app, { acceso: t.acceso, renovacion: t.renovacion }, d, a));

/** Envía una sola vez y devuelve el cuerpo del 2xx. */
async function pedirToken(
  app: CredencialesX,
  cuerpo: URLSearchParams,
  operacion: Operacion,
  d: DependenciasX,
  a: AjustesX,
): Promise<unknown> {
  const i = await enviarOAuth(d, "/2/oauth2/token", cuerpo, app, a);
  if (i.clase === "no_salio") throw new ErrorXNoDisponible();
  if (i.clase !== "respuesta" || i.estado >= 500) throw new ErrorXResultadoIncierto(operacion);
  if (i.estado < 300) return i.cuerpo;
  const error = (i.cuerpo as { error?: unknown } | null | undefined)?.error;
  if (i.estado === 401 || error === "invalid_client") throw new ErrorXConfiguracion();
  if (error === "invalid_grant") {
    if (operacion === "renovacion") throw new ErrorXAutorizacionCaducada();
    throw new ErrorXAutorizacionRechazada("codigo_rechazado");
  }
  if (i.estado === 429) {
    const ms = esperaPedida(i.cabeceras, d.ahora()) ?? a.esperaMaximaMs;
    throw new ErrorXLimite(new Date(d.ahora().getTime() + ms));
  }
  throw new ErrorXPeticionRechazada(i.estado);
}

function leerRespuesta(cuerpo: unknown) {
  const c = (cuerpo ?? {}) as Record<string, unknown>;
  const secreto = (v: unknown) => (typeof v === "string" && v !== "" ? new Secreto(v) : undefined);
  const vida = c.expires_in;
  return {
    scope: c.scope,
    acceso: secreto(c.access_token),
    renovacion: secreto(c.refresh_token),
    vida: typeof vida === "number" && vida > 0 && vida <= VIDA_MAXIMA_S ? vida : undefined,
  };
}

const autorizacion = (
  acceso: Secreto,
  renovacion: Secreto,
  desde: Date,
  vida: number,
  permisos: readonly Permiso[],
): Autorizacion =>
  Object.freeze({ acceso, renovacion, permisos, venceEn: new Date(desde.getTime() + vida * 1000) });

export async function canjear(
  app: AppX,
  codigo: Secreto,
  verificador: Secreto,
  d: DependenciasX,
  ajustes?: Partial<AjustesX>,
): Promise<Autorizacion> {
  const a = resolverAjustes(ajustes);
  exigirUrlRetorno(app.urlRetorno);
  // Antes de enviar: el vencimiento calculado nunca queda más allá del real.
  const desde = d.ahora();
  const cuerpo = new URLSearchParams({
    grant_type: "authorization_code",
    code: codigo.revelar(),
    code_verifier: verificador.revelar(),
    redirect_uri: app.urlRetorno,
  });
  const r = leerRespuesta(await pedirToken(app, cuerpo, "canje", d, a));
  // Sin ningún token no hay permisos que juzgar ni nada que retirar.
  if (!r.acceso && !r.renovacion) throw new ErrorXCanjeIncompleto(false);
  const permisos = revisarPermisos(r.scope);
  if (!permisos.valido) throw new ErrorXPermisosIndebidos(await retirarLlegados(app, r, d, a));
  // Uno que no se puede guardar no sirve: se retira como lo demás.
  if (!r.acceso || !r.renovacion || !r.vida || !cabe(r.acceso) || !cabe(r.renovacion)) {
    throw new ErrorXCanjeIncompleto(await retirarLlegados(app, r, d, a));
  }
  return autorizacion(r.acceso, r.renovacion, desde, r.vida, permisos.permisos);
}

export async function renovar(
  app: CredencialesX,
  previa: Autorizacion,
  d: DependenciasX,
  ajustes?: Partial<AjustesX>,
): Promise<Autorizacion> {
  const a = resolverAjustes(ajustes);
  const desde = d.ahora();
  const cuerpo = new URLSearchParams({ grant_type: "refresh_token", refresh_token: previa.renovacion.revelar() });
  const r = leerRespuesta(await pedirToken(app, cuerpo, "renovacion", d, a));
  // X puede omitir `scope` si no cambió (RFC 6749 §5.1): desconectar por eso sería un error nuestro.
  if (r.scope !== undefined && !revisarPermisos(r.scope).valido) {
    const vivos = { acceso: r.acceso ?? previa.acceso, renovacion: r.renovacion ?? previa.renovacion };
    throw new ErrorXPermisosIndebidos(await retirarLlegados(app, vivos, d, a));
  }
  if (!r.acceso || !r.renovacion || !r.vida || !cabe(r.acceso) || !cabe(r.renovacion)) {
    // Lo llegado no se puede usar: no se deja vivo. Donde X no mandó nada nuevo, la previa puede seguir sirviendo.
    const vivos = { acceso: r.acceso ?? previa.acceso, renovacion: r.renovacion ?? previa.renovacion };
    throw new ErrorXRenovacionIncompleta(await retirarLlegados(app, vivos, d, a));
  }
  return autorizacion(r.acceso, r.renovacion, desde, r.vida, previa.permisos);
}
