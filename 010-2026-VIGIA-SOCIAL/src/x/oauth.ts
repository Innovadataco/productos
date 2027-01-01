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
import { enviarOAuth, type AppX, type CredencialesX, type DependenciasX } from "./transporte";

export interface Autorizacion {
  readonly acceso: Secreto;
  readonly renovacion: Secreto;
  readonly venceEn: Date;
  readonly permisos: readonly Permiso[];
}

export interface ResultadoRetiro {
  readonly acceso: boolean;
  readonly renovacion: boolean;
  /** `true`: al menos un intento de retirar la renovación salió hacia X (un corte por tiempo pudo llegar). */
  readonly enviado: boolean;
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

async function intentarRetiro(
  app: CredencialesX,
  token: Secreto,
  pista: Pista,
  d: DependenciasX,
  a: AjustesX,
  alSalir: () => void,
): Promise<boolean> {
  const cuerpo = new URLSearchParams({ token: token.revelar(), token_type_hint: pista });
  for (let numero = 1; ; numero += 1) {
    const intento = await enviarOAuth(d, "/2/oauth2/revoke", cuerpo, app, a);
    if (intento.clase !== "no_salio") alSalir();
    // Solo cuenta lo que X dice con todas las letras. Un 2xx ilegible o sin el campo es «no se sabe».
    if (intento.clase === "ilegible") return false;
    if (intento.clase === "respuesta" && intento.estado < 300) {
      return (intento.cuerpo as { revoked?: unknown } | null | undefined)?.revoked === true;
    }
    const decision = decidir(intento, numero, d.ahora(), d.azar(), a);
    if (decision.accion === "fallar") return false;
    await d.esperar(decision.esperaMs);
  }
}

/** Nunca lanza: un fallo aquí no puede dejar sin intentar el otro token ni tapar el error de quien llama. */
async function retirarUno(
  app: CredencialesX,
  token: Secreto,
  pista: Pista,
  d: DependenciasX,
  a: AjustesX,
  alSalir: () => void = () => {},
): Promise<boolean> {
  try {
    return await intentarRetiro(app, token, pista, d, a, alSalir);
  } catch {
    return false;
  }
}

/** La renovación va primero: es la que dura meses. Se intentan las dos aunque falle una. */
export async function retirar(
  app: CredencialesX,
  tokens: Pick<Autorizacion, "acceso" | "renovacion">,
  d: DependenciasX,
  ajustes?: Partial<AjustesX>,
): Promise<ResultadoRetiro> {
  const a = resolverAjustes(ajustes);
  let enviado = false;
  const renovacion = await retirarUno(app, tokens.renovacion, "refresh_token", d, a, () => {
    enviado = true;
  });
  const acceso = await retirarUno(app, tokens.acceso, "access_token", d, a);
  return Object.freeze({ acceso, renovacion, enviado });
}

/** `true` solo si había algo que retirar y X confirmó todo. */
async function retirarLlegados(app: CredencialesX, t: Tokens, d: DependenciasX, a: AjustesX): Promise<boolean> {
  const hechos: boolean[] = [];
  const llegados = [[t.renovacion, "refresh_token"], [t.acceso, "access_token"]] as const;
  for (const [token, pista] of llegados) {
    if (token) hechos.push(await retirarUno(app, token, pista, d, a));
  }
  return hechos.length > 0 && hechos.every(Boolean);
}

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
