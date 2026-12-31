/** El token de sesión y su huella. El token solo lo tiene quien lo usa; en la base va la huella. */
import { createHash, randomBytes } from "node:crypto";

const BYTES_DE_TOKEN = 32;
/** base64url sin relleno: 4 caracteres por cada 3 bytes. */
const LARGO_DE_TOKEN = Math.ceil((BYTES_DE_TOKEN * 4) / 3);

export function nuevoToken(): string {
  return randomBytes(BYTES_DE_TOKEN).toString("base64url");
}

/** `Buffer.from` sola acepta casi cualquier cosa: solo vale si volver a codificar da el mismo texto. */
function tieneFormaDeToken(token: string): boolean {
  if (typeof token !== "string" || token.length !== LARGO_DE_TOKEN) return false;
  const bytes = Buffer.from(token, "base64url");
  return bytes.length === BYTES_DE_TOKEN && bytes.toString("base64url") === token;
}

const sha256 = (token: string): Buffer => createHash("sha256").update(token, "utf8").digest();

/** SHA-256 del texto del token; null si no tiene la forma de uno. */
export function huellaDeToken(token: string): Buffer | null {
  return tieneFormaDeToken(token) ? sha256(token) : null;
}

/** Un token nuevo con su huella, que en uno recién hecho siempre existe. */
export function nuevoTokenConHuella(): { readonly token: string; readonly huella: Buffer } {
  const token = nuevoToken();
  return Object.freeze({ token, huella: sha256(token) });
}
