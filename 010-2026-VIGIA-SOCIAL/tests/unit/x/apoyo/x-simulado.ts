/**
 * X simulado: un `fetch` falso que registra, responde por guion y rechaza todo destino desconocido.
 * Su lista de rutas es propia a propósito: si el conector inventa una, aquí se ve.
 */
import type { DependenciasX } from "@/x/transporte";

export type Paso =
  | { readonly estado?: number; readonly cuerpo?: unknown; readonly texto?: string; readonly cabeceras?: Record<string, string> }
  | { readonly corte: string | null }
  | { readonly causa: unknown }
  | { readonly cuelga: true }
  | { readonly cuerpoSinFin: true; readonly estado?: number };

export interface Peticion {
  readonly metodo: string;
  readonly url: URL;
  readonly cabeceras: Headers;
  readonly cuerpo: URLSearchParams | null;
  readonly redirect: string | undefined;
  readonly senal: AbortSignal | null;
}

const GET = [/^\/2\/users\/(me|\d{1,19}(\/(tweets|mentions))?)$/, /^\/2\/tweets\/search\/(recent|all)$/];
const POST = [/^\/2\/oauth2\/(token|revoke)$/];

function conocido(metodo: string, url: URL): boolean {
  if (url.origin !== "https://api.x.com") return false;
  const rutas = metodo === "GET" ? GET : metodo === "POST" ? POST : [];
  return rutas.some((r) => r.test(url.pathname));
}

/** Como X: sin decir de qué clase es el token, no lo retira. Aceptarlo aquí escondería esa falla. */
export function faltaLaClase(url: URL, cuerpo: URLSearchParams | null): Response | null {
  if (!url.pathname.endsWith("/revoke")) return null;
  if (["refresh_token", "access_token"].includes(cuerpo?.get("token_type_hint") ?? "")) return null;
  const error = { error: "invalid_request", error_description: "Missing required parameter [token_type_hint]." };
  return new Response(JSON.stringify(error), { status: 400 });
}

/** Un X que retira de verdad: sin la clase de token no lo hace, y el acceso retirado deja de servir. */
export function xQueRetira(): typeof globalThis.fetch {
  const retirados = new Set<string>();
  return (async (entrada: string | URL | Request, opciones: RequestInit = {}) => {
    const url = new URL(String(entrada));
    if (url.pathname.endsWith("/revoke")) {
      const cuerpo = new URLSearchParams(String(opciones.body));
      const rechazo = faltaLaClase(url, cuerpo);
      if (rechazo) return rechazo;
      retirados.add(`Bearer ${cuerpo.get("token")}`);
      return new Response(JSON.stringify({ revoked: true }));
    }
    const sirve = !retirados.has(new Headers(opciones.headers).get("authorization") ?? "");
    return new Response("{}", { status: sirve ? 200 : 401 });
  }) as typeof globalThis.fetch;
}

function responder(paso: Paso): Promise<Response> {
  if ("causa" in paso) return Promise.reject(new TypeError("fetch failed", { cause: paso.causa }));
  if ("cuelga" in paso) return new Promise<Response>(() => {});
  if ("corte" in paso) {
    const causa = paso.corte === null ? undefined : { code: paso.corte };
    return Promise.reject(new TypeError("fetch failed", { cause: causa }));
  }
  if ("cuerpoSinFin" in paso) {
    const flujo = new ReadableStream<Uint8Array>({ start: (c) => c.enqueue(new TextEncoder().encode("{")) });
    return Promise.resolve(new Response(flujo, { status: paso.estado ?? 200 }));
  }
  const texto = paso.texto ?? JSON.stringify(paso.cuerpo ?? {});
  return Promise.resolve(new Response(texto, { status: paso.estado ?? 200, headers: paso.cabeceras }));
}

export function crearXSimulado(guion: readonly Paso[]) {
  const peticiones: Peticion[] = [];
  const rechazadas: string[] = [];
  const fetch: typeof globalThis.fetch = (async (entrada: string | URL | Request, opciones: RequestInit = {}) => {
    const url = new URL(String(entrada));
    const metodo = opciones.method ?? "GET";
    const paso = guion[peticiones.length];
    if (!conocido(metodo, url) || paso === undefined) {
      rechazadas.push(`${metodo} ${url.href}`);
      throw new Error("X simulado: petición no permitida o fuera del guion");
    }
    peticiones.push({
      metodo,
      url,
      cabeceras: new Headers(opciones.headers),
      cuerpo: opciones.body === undefined ? null : new URLSearchParams(String(opciones.body)),
      redirect: opciones.redirect,
      senal: opciones.signal ?? null,
    });
    const respuesta = faltaLaClase(url, peticiones.at(-1)!.cuerpo) ?? (await responder(paso));
    const destino = respuesta.headers.get("location");
    if (respuesta.status < 300 || respuesta.status > 399 || destino === null) return respuesta;
    // Como el `fetch` real: «manual» entrega el 3xx, «error» falla y la omisión lo sigue con sus cabeceras.
    if (opciones.redirect === "manual") return respuesta;
    if (opciones.redirect === "error") throw new TypeError("fetch failed", { cause: new Error("redirect") });
    return fetch(destino, opciones);
  }) as typeof globalThis.fetch;
  return { fetch, peticiones, rechazadas };
}

export const AHORA = new Date("2030-01-02T00:00:00.000Z");

export function dependencias(fetch: typeof globalThis.fetch, cambios: Partial<DependenciasX> = {}) {
  const esperas: number[] = [];
  let semilla = 0;
  const d: DependenciasX = {
    fetch,
    ahora: () => AHORA,
    esperar: async (ms) => void esperas.push(ms),
    azar: () => 0.5,
    bytesAleatorios: (n) => new Uint8Array(n).fill(++semilla),
    ...cambios,
  };
  return { d, esperas };
}
