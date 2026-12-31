/**
 * La dirección del modelo solo puede ser del propio equipo o de la red privada; con otra, falla cerrado.
 * Adaptado de 002-2026-PROTECCION-INFANTIL/src/lib/ai/ollama-config.ts (commit 70632f845d4d94839df2b044ec24b36bf0fdeb95).
 */
import { ErrorIa } from "./fallos";

/** `new URL` ya normaliza las otras escrituras de IPv4 (hexadecimal, entera, abreviada) a cuatro números. */
const IPV4 = /^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/;
/** El nombre del equipo, tal como lo entrega `URL`: IPv6 llega con corchetes. */
const PROPIOS: readonly string[] = Object.freeze(["localhost", "[::1]"]);

function esPrivada(equipo: string): boolean {
  const partes = IPV4.exec(equipo);
  if (!partes) return false;
  const a = Number(partes[1]);
  const b = Number(partes[2]);
  return (
    a === 127 ||
    a === 10 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

function analizar(texto: string): URL | null {
  // `URL` borra una consulta o un fragmento vacíos: se miran en el texto.
  if (typeof texto !== "string" || /[?#]/.test(texto) || !URL.canParse(texto)) return null;
  return new URL(texto);
}

/** Solo el origen: sin usuario, clave, ruta, consulta ni fragmento. El error no repite la dirección. */
export function validarDireccion(texto: string): URL {
  const url = analizar(texto);
  const sirve =
    url !== null &&
    (url.protocol === "http:" || url.protocol === "https:") &&
    url.username === "" &&
    url.password === "" &&
    url.pathname === "/" &&
    (PROPIOS.includes(url.hostname) || esPrivada(url.hostname));
  if (!sirve) throw new ErrorIa("DIRECCION_NO_PERMITIDA");
  return url;
}
