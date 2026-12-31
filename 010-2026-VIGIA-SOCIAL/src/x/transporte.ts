/**
 * Un solo envío a api.x.com: ni reintentos ni contador. Las rutas son listas cerradas y el resultado dice
 * qué pasó sin arrastrar el error de Node, que puede traer la URL o la causa.
 */
import { ErrorXConfiguracion } from "./errores";
import { AJUSTES_X } from "./parametros";
import type { Secreto } from "./secreto";

export interface DependenciasX {
  readonly fetch: typeof globalThis.fetch;
  readonly ahora: () => Date;
  /** Debe atender la señal y rechazar en cuanto se aborte: si no, cancelar aguarda la espera entera. */
  readonly esperar: (ms: number, senal?: AbortSignal) => Promise<void>;
  readonly azar: () => number;
  readonly bytesAleatorios: (n: number) => Uint8Array;
}

/** Lo que basta para renovar y retirar. */
export interface CredencialesX {
  readonly idCliente: string;
  readonly secreto?: Secreto;
}

export interface AppX extends CredencialesX {
  readonly urlRetorno: string;
}

export type RutaLectura =
  | "/2/users/me"
  | `/2/users/${string}`
  | `/2/users/${string}/tweets`
  | `/2/users/${string}/mentions`
  | "/2/tweets/search/recent"
  | "/2/tweets/search/all";
export type RutaOAuth = "/2/oauth2/token" | "/2/oauth2/revoke";

export type Intento =
  | { readonly clase: "respuesta"; readonly estado: number; readonly cabeceras: Headers; readonly cuerpo: unknown }
  | { readonly clase: "ilegible"; readonly estado: number }
  | { readonly clase: "no_salio" }
  | { readonly clase: "incierto" };

export interface OpcionesEnvio {
  readonly plazoMs: number;
  readonly respuestaMaximaBytes: number;
  readonly senal?: AbortSignal;
}

const BASE = "https://api.x.com";
// El tipo no basta: `${string}` admite «../». Se comprueba el texto entero antes de armar la URL.
const RUTAS_LECTURA: readonly RegExp[] = [
  /^\/2\/users\/me$/,
  /^\/2\/users\/[0-9]{1,19}(\/(tweets|mentions))?$/,
  /^\/2\/tweets\/search\/(recent|all)$/,
];
const RUTAS_OAUTH: readonly string[] = ["/2/oauth2/token", "/2/oauth2/revoke"];
// Fallos en los que la petición no llegó a salir. ETIMEDOUT no está: puede ocurrir con ella ya enviada.
const NO_SALIO: readonly unknown[] = ["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "UND_ERR_CONNECT_TIMEOUT"];
// Estos solo cuando fallan al conectar.
const SIN_RUTA: readonly unknown[] = ["ENETUNREACH", "EHOSTUNREACH"];
// Un token con espacios o controles no es de X, y en una cabecera haría fallar `fetch` como si fuera un corte.
const TOKEN_ENVIABLE = /^[\x21-\x7e]+$/;

function falloSinEnviar(causa: unknown): boolean {
  const { code, syscall } = (causa ?? {}) as { code?: unknown; syscall?: unknown };
  return NO_SALIO.includes(code) || (SIN_RUTA.includes(code) && syscall === "connect");
}

function noSalio(error: unknown): boolean {
  const causa = (error as { cause?: unknown } | null)?.cause;
  // Con varias direcciones llega un grupo, y su `code` es solo el del primero: tienen que cumplir todas.
  const grupo = (causa as { errors?: unknown } | null | undefined)?.errors;
  if (!Array.isArray(grupo)) return falloSinEnviar(causa);
  return grupo.length > 0 && grupo.every(falloSinEnviar);
}

/** `null`: el cuerpo pasó del tope, se cortó o venció el plazo. */
async function leerTexto(r: Response, tope: number, cortado: Promise<never>): Promise<string | null> {
  if (!r.body) return "";
  const lector = r.body.getReader();
  const trozos: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await Promise.race([lector.read(), cortado]);
      if (done) return Buffer.concat(trozos).toString("utf8");
      total += value.byteLength;
      if (total > tope) break;
      trozos.push(value);
    }
  } catch {
    // El motivo no importa: el cuerpo no está completo.
  }
  // Sin `await`: cancelar un flujo colgado también puede colgarse.
  void lector.cancel().catch(() => {});
  return null;
}

function interpretar(estado: number, ok: boolean, cabeceras: Headers, texto: string | null): Intento {
  if (texto !== null) {
    try {
      return { clase: "respuesta", estado, cabeceras, cuerpo: JSON.parse(texto) as unknown };
    } catch {
      // No es JSON.
    }
  }
  // Un error sin cuerpo legible sigue valiendo por su estado y sus cabeceras.
  return ok ? { clase: "ilegible", estado } : { clase: "respuesta", estado, cabeceras, cuerpo: undefined };
}

async function enviar(d: DependenciasX, url: string, peticion: RequestInit, o: OpcionesEnvio): Promise<Intento> {
  if (o.senal?.aborted) return { clase: "no_salio" };
  const control = new AbortController();
  const cortar = () => control.abort();
  const reloj = setTimeout(cortar, o.plazoMs);
  o.senal?.addEventListener("abort", cortar, { once: true });
  // El plazo se vigila también aquí: no depende de que `fetch` o el cuerpo atiendan la señal.
  const cortado = new Promise<never>((_, rechazar) => {
    control.signal.addEventListener("abort", () => rechazar(new Error("cortado")), { once: true });
  });
  cortado.catch(() => {});
  try {
    // «manual»: el 3xx llega como respuesta y no se sigue, así el token no viaja a otro host.
    const llamada = d.fetch(url, { ...peticion, redirect: "manual", signal: control.signal });
    const r = await Promise.race([llamada, cortado]);
    // Estado 0: una redirección opaca o un error de red. Node no lo entrega, pero no puede pasar por éxito.
    if (r.status < 200) return { clase: "incierto" };
    const texto = await leerTexto(r, o.respuestaMaximaBytes, cortado);
    return interpretar(r.status, r.ok, r.headers, texto);
  } catch (error) {
    return { clase: noSalio(error) ? "no_salio" : "incierto" };
  } finally {
    clearTimeout(reloj);
    o.senal?.removeEventListener("abort", cortar);
  }
}

export async function enviarLectura(
  d: DependenciasX,
  ruta: RutaLectura,
  consulta: URLSearchParams,
  token: Secreto,
  o: OpcionesEnvio,
): Promise<Intento> {
  if (!RUTAS_LECTURA.some((r) => r.test(ruta))) throw new ErrorXConfiguracion();
  if (!TOKEN_ENVIABLE.test(token.revelar())) throw new ErrorXConfiguracion();
  const cola = consulta.toString();
  const url = `${BASE}${ruta}${cola ? `?${cola}` : ""}`;
  return enviar(d, url, { method: "GET", headers: { authorization: `Bearer ${token.revelar()}` } }, o);
}

export async function enviarOAuth(
  d: DependenciasX,
  ruta: RutaOAuth,
  cuerpo: URLSearchParams,
  app: CredencialesX,
  o: OpcionesEnvio = AJUSTES_X,
): Promise<Intento> {
  if (!RUTAS_OAUTH.includes(ruta)) throw new ErrorXConfiguracion();
  const datos = new URLSearchParams(cuerpo);
  const cabeceras: Record<string, string> = { "content-type": "application/x-www-form-urlencoded" };
  // Confidencial: Basic y sin client_id. Público: client_id en el cuerpo.
  if (app.secreto) {
    const par = `${app.idCliente}:${app.secreto.revelar()}`;
    cabeceras.authorization = `Basic ${Buffer.from(par).toString("base64")}`;
  } else {
    datos.set("client_id", app.idCliente);
  }
  return enviar(d, `${BASE}${ruta}`, { method: "POST", headers: cabeceras, body: datos.toString() }, o);
}
