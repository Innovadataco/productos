/**
 * Sobre AES-256-GCM (adaptado de 008): {"v":1,"kid":"v<n>","iv","tag","ct"} en base64. IV aleatorio por sobre,
 * etiqueta completa exigida al abrir y un AAD obligatorio que ata el sobre a su lugar: copiado a otro, no abre.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { decodificarBase64Estricta } from "./base64";
import { ErrorCifrado } from "./errores";
import { esVersion, LARGO_CLAVE } from "./llavero";

const ALGORITMO = "aes-256-gcm";
const LARGO_IV = 12;
const LARGO_ETIQUETA = 16;
const VERSION_SOBRE = 1;
const CAMPOS = ["ct", "iv", "kid", "tag", "v"].join(",");

export type Sobre = {
  readonly v: typeof VERSION_SOBRE;
  readonly kid: string;
  readonly iv: string;
  readonly tag: string;
  readonly ct: string;
};

const bytesDe = (valor: unknown): number | null =>
  typeof valor === "string" ? (decodificarBase64Estricta(valor)?.length ?? null) : null;

export function esSobre(valor: unknown): valor is Sobre {
  if (typeof valor !== "object" || valor === null || Object.keys(valor).sort().join(",") !== CAMPOS) return false;
  const { v, kid, iv, tag, ct } = valor as Record<string, unknown>;
  return (
    v === VERSION_SOBRE &&
    typeof kid === "string" &&
    esVersion(kid) &&
    bytesDe(iv) === LARGO_IV &&
    bytesDe(tag) === LARGO_ETIQUETA &&
    bytesDe(ct) !== null
  );
}

function exigirClaveYAad(clave: Buffer, aad: string): void {
  if (clave.length !== LARGO_CLAVE) throw new ErrorCifrado(`La clave debe ser de ${LARGO_CLAVE} bytes.`);
  if (aad === "") throw new ErrorCifrado("El AAD es obligatorio.");
}

export function cifrar(datos: Buffer, aad: string, clave: Buffer, kid: string): Sobre {
  exigirClaveYAad(clave, aad);
  if (!esVersion(kid)) throw new ErrorCifrado("El identificador de la clave debe ser una versión («v1»).");
  const iv = randomBytes(LARGO_IV);
  const cifrador = createCipheriv(ALGORITMO, clave, iv, { authTagLength: LARGO_ETIQUETA });
  cifrador.setAAD(Buffer.from(aad, "utf8"));
  const ct = Buffer.concat([cifrador.update(datos), cifrador.final()]);
  return {
    v: VERSION_SOBRE,
    kid,
    iv: iv.toString("base64"),
    tag: cifrador.getAuthTag().toString("base64"),
    ct: ct.toString("base64"),
  };
}

/** Falla cerrado: nunca devuelve nada sin autenticar. */
export function descifrar(valor: unknown, aad: string, clave: Buffer): Buffer {
  if (!esSobre(valor)) throw new ErrorCifrado("El valor no es un sobre cifrado válido.");
  exigirClaveYAad(clave, aad);
  try {
    const iv = Buffer.from(valor.iv, "base64");
    const descifrador = createDecipheriv(ALGORITMO, clave, iv, { authTagLength: LARGO_ETIQUETA });
    descifrador.setAAD(Buffer.from(aad, "utf8"));
    descifrador.setAuthTag(Buffer.from(valor.tag, "base64"));
    return Buffer.concat([descifrador.update(Buffer.from(valor.ct, "base64")), descifrador.final()]);
  } catch {
    // El error de Node no se propaga (ni como causa): solo dice que la etiqueta no cuadró.
    throw new ErrorCifrado("El sobre no se pudo autenticar: fue alterado, se movió de lugar o la clave no es.");
  }
}
