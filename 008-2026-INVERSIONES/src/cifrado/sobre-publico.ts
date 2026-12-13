/**
 * Sobre de clave pública (R-SOBRE, D-035): quien cifra solo tiene la PÚBLICA y no puede descifrar lo que guardó.
 * Formato v2, todo en base64: {"v":2,"kid":"v<n>","epk","sal","iv","ct","tag"}.
 * - epk: clave pública X25519 EFÍMERA (32 bytes), nueva por mensaje. Su privada se descarta al cifrar.
 * - Clave de contenido: HKDF-SHA256(secreto X25519, sal aleatoria de 32 bytes, info fija «inv008-ia-sobre-v2») → 32 bytes.
 * - AES-256-GCM con IV aleatorio de 12 bytes y etiqueta de 16.
 * - AAD obligatorio = ["inv008", 2, kid, ...contexto] en JSON; el contexto es `tabla.campo` y la llave de la fila.
 * Claves:
 * - Pública: INV_IA_SOBRE_PUBLICA_V<n>, en PEM SPKI («-----BEGIN PUBLIC KEY-----») o base64 estricta de los 32 bytes crudos.
 *   Con varias versiones se cifra con la más alta.
 * - Privada: SOLO por archivo. INV_IA_SOBRE_PRIVADA_ARCHIVO_V<n> trae la RUTA (PEM PKCS8, permisos exactos 600), nunca el contenido.
 * Todo falla cerrado con ErrorCifrado (mensaje fijo, sin rutas, claves ni datos). Se lee al usarse, no al importar.
 */
import {
  createCipheriv,
  createDecipheriv,
  createPrivateKey,
  createPublicKey,
  diffieHellman,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
  type KeyObject,
} from "node:crypto";
import { closeSync, constants, fstatSync, openSync, readFileSync } from "node:fs";
import { decodificarBase64Estricta } from "./base64";
import { ErrorCifrado } from "./errores";
import { esVersion, type Entorno } from "./llavero";

const VERSION_SOBRE = 2;
const DOMINIO = "inv008";
const INFO_HKDF = "inv008-ia-sobre-v2";
const LARGO_X25519 = 32;
const LARGO_SAL = 32;
const LARGO_IV = 12;
const LARGO_ETIQUETA = 16;
const LLAVES = ["ct", "epk", "iv", "kid", "sal", "tag", "v"] as const;
const PREFIJO_SPKI_X25519 = Buffer.from("302a300506032b656e032100", "hex");
const PREFIJO_PUBLICA = "INV_IA_SOBRE_PUBLICA_V";
const PREFIJO_PRIVADA = "INV_IA_SOBRE_PRIVADA_ARCHIVO_V";
const NUMERO = /^[1-9][0-9]{0,5}$/;
const PERMISOS_ESPERADOS = 0o600;

export type SobrePublico = {
  readonly v: typeof VERSION_SOBRE;
  readonly kid: string;
  readonly epk: string;
  readonly sal: string;
  readonly iv: string;
  readonly ct: string;
  readonly tag: string;
};

/** Lo que ata el sobre a su lugar: `tabla.campo` y la llave de la fila. Obligatorio y no vacío. */
export type ContextoSobre = readonly (string | number)[];

export interface OpcionesCifrado {
  readonly kid: string;
  readonly aad: ContextoSobre;
}

const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const bytesDe = (v: unknown): Buffer | null => (typeof v === "string" ? decodificarBase64Estricta(v) : null);

function validarContexto(aad: unknown): asserts aad is ContextoSobre {
  const bueno =
    Array.isArray(aad) &&
    aad.length > 0 &&
    aad.every((p) => (typeof p === "string" && p !== "") || (typeof p === "number" && Number.isSafeInteger(p)));
  if (!bueno) throw new ErrorCifrado("CONTEXTO_INVALIDO");
}

const aadDe = (kid: string, contexto: ContextoSobre) => Buffer.from(JSON.stringify([DOMINIO, VERSION_SOBRE, kid, ...contexto]), "utf8");

function publicaDeCrudo(crudo: Buffer): KeyObject {
  return createPublicKey({ key: Buffer.concat([PREFIJO_SPKI_X25519, crudo]), format: "der", type: "spki" });
}

const crudoDe = (publica: KeyObject): Buffer => (publica.export({ format: "der", type: "spki" }) as Buffer).subarray(-LARGO_X25519);

function claveDeContenido(secreto: Buffer, sal: Buffer): Buffer {
  return Buffer.from(hkdfSync("sha256", secreto, sal, INFO_HKDF, 32));
}

export function esSobrePublico(valor: unknown): valor is SobrePublico {
  if (!esObjeto(valor)) return false;
  if (Object.keys(valor).sort().join(",") !== LLAVES.join(",")) return false;
  const { v, kid, epk, sal, iv, ct, tag } = valor;
  const punto = bytesDe(epk);
  return (
    v === VERSION_SOBRE &&
    typeof kid === "string" &&
    esVersion(kid) &&
    // X25519 ignora el bit alto de u: dos epk distintos darían el mismo secreto. Solo se acepta la forma con el bit en 0.
    punto?.length === LARGO_X25519 &&
    (punto[LARGO_X25519 - 1]! & 0x80) === 0 &&
    bytesDe(sal)?.length === LARGO_SAL &&
    bytesDe(iv)?.length === LARGO_IV &&
    bytesDe(tag)?.length === LARGO_ETIQUETA &&
    bytesDe(ct) !== null
  );
}

/** Cifra para la pública del destinatario. No hay forma de descifrar con lo que se tiene aquí. */
export function cifrar(textoPlano: string, publica: KeyObject, { kid, aad }: OpcionesCifrado): SobrePublico {
  validarContexto(aad);
  if (!esVersion(kid)) throw new ErrorCifrado("CLAVE_ACTIVA_INVALIDA");
  if (publica?.type !== "public" || publica.asymmetricKeyType !== "x25519") throw new ErrorCifrado("CLAVE_INVALIDA", kid);
  const efimera = generateKeyPairSync("x25519");
  const secreto = diffieHellman({ privateKey: efimera.privateKey, publicKey: publica });
  const sal = randomBytes(LARGO_SAL);
  const iv = randomBytes(LARGO_IV);
  const cifrador = createCipheriv("aes-256-gcm", claveDeContenido(secreto, sal), iv, { authTagLength: LARGO_ETIQUETA });
  cifrador.setAAD(aadDe(kid, aad));
  const ct = Buffer.concat([cifrador.update(textoPlano, "utf8"), cifrador.final()]);
  return {
    v: VERSION_SOBRE,
    kid,
    epk: crudoDe(efimera.publicKey).toString("base64"),
    sal: sal.toString("base64"),
    iv: iv.toString("base64"),
    ct: ct.toString("base64"),
    tag: cifrador.getAuthTag().toString("base64"),
  };
}

/** Descifra con la privada de la versión que diga el sobre. Falla cerrado; nunca devuelve texto sin autenticar. */
export function descifrar(sobre: unknown, privadas: ReadonlyMap<string, KeyObject>, aad: ContextoSobre): string {
  validarContexto(aad);
  if (!esSobrePublico(sobre)) throw new ErrorCifrado("SOBRE_INVALIDO");
  const privada = privadas.get(sobre.kid);
  if (!privada) throw new ErrorCifrado("CLAVE_NO_DISPONIBLE", sobre.kid);
  if (privada.type !== "private" || privada.asymmetricKeyType !== "x25519") throw new ErrorCifrado("CLAVE_INVALIDA", sobre.kid);
  try {
    const secreto = diffieHellman({ privateKey: privada, publicKey: publicaDeCrudo(Buffer.from(sobre.epk, "base64")) });
    const descifrador = createDecipheriv("aes-256-gcm", claveDeContenido(secreto, Buffer.from(sobre.sal, "base64")), Buffer.from(sobre.iv, "base64"), {
      authTagLength: LARGO_ETIQUETA,
    });
    descifrador.setAAD(aadDe(sobre.kid, aad));
    descifrador.setAuthTag(Buffer.from(sobre.tag, "base64"));
    return Buffer.concat([descifrador.update(Buffer.from(sobre.ct, "base64")), descifrador.final()]).toString("utf8");
  } catch {
    // El error de Node no se propaga: solo dice que no se pudo autenticar.
    throw new ErrorCifrado("AUTENTICACION_FALLIDA");
  }
}

/** Versiones («v1»…) de las variables con ese prefijo y valor no vacío, de menor a mayor. */
function versionesDe(entorno: Entorno, prefijo: string): { version: string; valor: string }[] {
  const lista: { n: number; valor: string }[] = [];
  for (const [nombre, bruto] of Object.entries(entorno)) {
    if (!nombre.startsWith(prefijo)) continue;
    const n = nombre.slice(prefijo.length);
    if (!NUMERO.test(n)) throw new ErrorCifrado("CLAVE_NOMBRE_INVALIDO");
    const valor = bruto?.trim() ?? "";
    if (valor !== "") lista.push({ n: Number(n), valor });
  }
  return lista.sort((a, b) => a.n - b.n).map(({ n, valor }) => ({ version: `v${n}`, valor }));
}

function publicaDeTexto(valor: string, version: string): KeyObject {
  try {
    if (valor.startsWith("-----BEGIN PUBLIC KEY-----")) {
      const clave = createPublicKey(valor);
      if (clave.asymmetricKeyType !== "x25519") throw new Error("tipo");
      return clave;
    }
    const crudo = decodificarBase64Estricta(valor);
    if (crudo?.length !== LARGO_X25519) throw new Error("largo");
    return publicaDeCrudo(crudo);
  } catch {
    throw new ErrorCifrado("CLAVE_INVALIDA", version);
  }
}

/** La pública de la versión más alta de INV_IA_SOBRE_PUBLICA_V<n>. Falla cerrado si falta o no es X25519. */
export function cargarPublica(entorno: Entorno = process.env): { readonly kid: string; readonly clave: KeyObject } {
  const todas = versionesDe(entorno, PREFIJO_PUBLICA);
  const ultima = todas.at(-1);
  if (!ultima) throw new ErrorCifrado("SOBRE_PUBLICA_AUSENTE");
  return { kid: ultima.version, clave: publicaDeTexto(ultima.valor, ultima.version) };
}

function leerPrivada(ruta: string, version: string): KeyObject {
  let fd: number;
  try {
    fd = openSync(ruta, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch {
    throw new ErrorCifrado("SOBRE_PRIVADA_AUSENTE");
  }
  try {
    // fstat sobre el descriptor ya abierto: no hay hueco entre comprobar los permisos y leer.
    const estado = fstatSync(fd);
    if (!estado.isFile() || (estado.mode & 0o777) !== PERMISOS_ESPERADOS) throw new ErrorCifrado("SOBRE_PRIVADA_PERMISOS");
    let clave: KeyObject;
    try {
      clave = createPrivateKey(readFileSync(fd));
    } catch {
      throw new ErrorCifrado("CLAVE_INVALIDA", version);
    }
    if (clave.asymmetricKeyType !== "x25519") throw new ErrorCifrado("CLAVE_INVALIDA", version);
    return clave;
  } finally {
    closeSync(fd);
  }
}

/** Las privadas por versión, de los ARCHIVOS que nombran INV_IA_SOBRE_PRIVADA_ARCHIVO_V<n>. Solo la app las carga. */
export function cargarPrivadas(entorno: Entorno = process.env): ReadonlyMap<string, KeyObject> {
  const todas = versionesDe(entorno, PREFIJO_PRIVADA);
  if (todas.length === 0) throw new ErrorCifrado("SOBRE_PRIVADA_AUSENTE");
  return new Map(todas.map(({ version, valor }) => [version, leerPrivada(valor, version)] as const));
}
