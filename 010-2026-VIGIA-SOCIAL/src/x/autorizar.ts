/** Primer tramo de OAuth 2.0 con PKCE: la URL de autorización y la comprobación del retorno. */
import { createHash, timingSafeEqual } from "node:crypto";
import { ErrorXAutorizacionRechazada, ErrorXConfiguracion } from "./errores";
import { PERMISOS } from "./permisos";
import { Secreto } from "./secreto";
import type { AppX, DependenciasX } from "./transporte";

export interface Preparacion {
  /** Lleva el `state` en claro: no se registra. */
  readonly url: string;
  readonly estado: Secreto;
  readonly verificador: Secreto;
}

const URL_AUTORIZAR = "https://x.com/i/oauth2/authorize";
const BYTES_ALEATORIOS = 32;
// En base64url, sin relleno.
const FORMA_DE_STATE = new RegExp(`^[A-Za-z0-9_-]{${Math.ceil((BYTES_ALEATORIOS * 4) / 3)}}$`);
// Solo aquí se admite http: el código no sale del equipo.
const LOCALES: readonly string[] = ["localhost", "127.0.0.1", "[::1]"];

/** Por `urlRetorno` vuelve el código: en claro viajaría a la vista. */
export function exigirUrlRetorno(urlRetorno: string): void {
  // El «#» se busca en el texto: `hash` queda vacío con un «#» final.
  if (!URL.canParse(urlRetorno) || urlRetorno.includes("#")) throw new ErrorXConfiguracion();
  const { protocol, hostname, username, password } = new URL(urlRetorno);
  const cifrada = protocol === "https:" || (protocol === "http:" && LOCALES.includes(hostname));
  if (!cifrada || username || password) throw new ErrorXConfiguracion();
}

/** Si el valor pudo salir de aquí. No dice que sea de nadie. */
export const esStateDeAutorizacion = (valor: string): boolean => FORMA_DE_STATE.test(valor);

export function prepararAutorizacion(app: AppX, d: DependenciasX): Preparacion {
  if (!app.idCliente) throw new ErrorXConfiguracion();
  exigirUrlRetorno(app.urlRetorno);
  const aleatorio = () => Buffer.from(d.bytesAleatorios(BYTES_ALEATORIOS)).toString("base64url");
  const estado = aleatorio();
  const verificador = aleatorio();
  const consulta = new URLSearchParams({
    response_type: "code",
    client_id: app.idCliente,
    redirect_uri: app.urlRetorno,
    scope: PERMISOS.join(" "),
    state: estado,
    code_challenge: createHash("sha256").update(verificador).digest("base64url"),
    code_challenge_method: "S256",
  });
  return Object.freeze({
    url: `${URL_AUTORIZAR}?${consulta.toString()}`,
    estado: new Secreto(estado),
    verificador: new Secreto(verificador),
  });
}

/** El valor solo si viene exactamente una vez: un parámetro repetido es un retorno manipulado. */
function unico(p: URLSearchParams, clave: string): string | null {
  const valores = p.getAll(clave);
  return valores.length === 1 && valores[0] ? valores[0] : null;
}

function iguales(a: string, b: string): boolean {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && timingSafeEqual(x, y);
}

export function comprobarRetorno(p: URLSearchParams, estado: Secreto): Secreto {
  // El state va primero: un retorno ajeno no puede cancelar la autorización en curso.
  const dado = unico(p, "state");
  if (dado === null || !iguales(dado, estado.revelar())) throw new ErrorXAutorizacionRechazada("estado_ajeno");
  if (p.has("error")) {
    const motivo = p.get("error") === "access_denied" ? "denegada" : "retorno_invalido";
    throw new ErrorXAutorizacionRechazada(motivo);
  }
  const codigo = unico(p, "code");
  if (codigo === null) throw new ErrorXAutorizacionRechazada("retorno_invalido");
  return new Secreto(codigo);
}
