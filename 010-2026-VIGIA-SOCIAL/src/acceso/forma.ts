import "server-only";
import type {
  Equipo,
  PedidoMirarEnlace,
  PedidoTerminarEntrada,
  PedidoTerminarRegistro,
} from "./contrato";

/**
 * Valida lo que llega del navegador y arma un objeto nuevo solo con lo que se usa. Cada función devuelve null si la
 * forma no sirve. No comprueba firmas, identidades ni el contenido de esos bytes: eso es de `webauthn.ts`.
 */

/** Topes en bytes decodificados. El de la credencial es el de la especificación y de la base. */
export const TOPES = Object.freeze({
  credencial: 1023,
  clientDataJSON: 3072,
  attestationObject: 12288,
  authenticatorData: 3072,
  signature: 768,
  userHandle: 64,
});

const BYTES_DE_CODIGO = 32;
const BASE64URL = /^[A-Za-z0-9_-]+$/;
const EQUIPOS: readonly Equipo[] = ["celular", "computador"];

const caracteresDe = (bytes: number) => Math.ceil((bytes * 4) / 3);

/** Los bytes de `texto` si es base64url canónica, sin relleno y dentro del tope; si no, null. */
export function bytesDeBase64url(texto: unknown, maximoDeCaracteres: number): Buffer | null {
  // El largo primero: nada grande llega a la expresión ni a decodificarse.
  if (typeof texto !== "string" || texto.length > maximoDeCaracteres || !BASE64URL.test(texto)) return null;
  const bytes = Buffer.from(texto, "base64url");
  return bytes.toString("base64url") === texto ? bytes : null;
}

type Objeto = Record<string, unknown>;

function objeto(valor: unknown): Objeto | null {
  return typeof valor === "object" && valor !== null && !Array.isArray(valor) ? (valor as Objeto) : null;
}

function campo(valor: unknown, tope: number): string | null {
  return bytesDeBase64url(valor, caracteresDe(tope)) === null ? null : (valor as string);
}

/** Todos los campos pedidos, cada uno dentro de su tope; null si falta o sobra largo en alguno. */
function campos<K extends keyof typeof TOPES>(origen: Objeto, nombres: readonly K[]): Record<K, string> | null {
  const leidos = nombres.map((nombre) => [nombre, campo(origen[nombre], TOPES[nombre])] as const);
  return leidos.every(([, valor]) => valor !== null) ? (Object.fromEntries(leidos) as Record<K, string>) : null;
}

export function leerPedidoConCodigo(cuerpo: unknown): PedidoMirarEnlace | null {
  const codigo = objeto(cuerpo)?.codigo;
  const bytes = bytesDeBase64url(codigo, caracteresDe(BYTES_DE_CODIGO));
  return bytes?.length === BYTES_DE_CODIGO ? { codigo: codigo as string } : null;
}

/** Para los pedidos sin datos (`{}`). */
export function leerPedidoVacio(cuerpo: unknown): Record<string, never> | null {
  return objeto(cuerpo) ? {} : null;
}

/** Lo común de las dos respuestas del equipo. */
function sobreDeCredencial(valor: unknown) {
  const credencial = objeto(valor);
  const respuesta = objeto(credencial?.response);
  const extensiones = objeto(credencial?.clientExtensionResults);
  if (!credencial || !respuesta || !extensiones || credencial.type !== "public-key") return null;
  const id = campo(credencial.id, TOPES.credencial);
  const rawId = campo(credencial.rawId, TOPES.credencial);
  if (id === null || rawId === null) return null;
  return { comun: { id, rawId, type: "public-key" as const }, respuesta, extensiones };
}

/** Solo `credProps.rk`, que es lo único que se mira (§3.5). */
function extensionesDeRegistro(extensiones: Objeto) {
  const rk = objeto(extensiones.credProps)?.rk;
  return typeof rk === "boolean" ? { credProps: { rk } } : {};
}

export function leerPedidoTerminarRegistro(cuerpo: unknown): PedidoTerminarRegistro | null {
  const pedido = objeto(cuerpo);
  const equipo = EQUIPOS.find((admitido) => admitido === pedido?.equipo);
  const sobre = sobreDeCredencial(pedido?.respuesta);
  const respuesta = sobre && campos(sobre.respuesta, ["clientDataJSON", "attestationObject"]);
  if (!equipo || !sobre || !respuesta) return null;
  return {
    equipo,
    respuesta: { ...sobre.comun, response: respuesta, clientExtensionResults: extensionesDeRegistro(sobre.extensiones) },
  };
}

export function leerPedidoTerminarEntrada(cuerpo: unknown): PedidoTerminarEntrada | null {
  const sobre = sobreDeCredencial(objeto(cuerpo)?.respuesta);
  const respuesta = sobre && campos(sobre.respuesta, ["clientDataJSON", "authenticatorData", "signature"]);
  if (!sobre || !respuesta) return null;
  // Sin `userHandle` la forma es válida: quien verifica exige que venga y que coincida.
  const crudo = sobre.respuesta.userHandle ?? null;
  const userHandle = crudo === null ? null : campo(crudo, TOPES.userHandle);
  if (crudo !== null && userHandle === null) return null;
  return {
    respuesta: {
      ...sobre.comun,
      response: userHandle === null ? respuesta : { ...respuesta, userHandle },
      clientExtensionResults: {},
    },
  };
}
