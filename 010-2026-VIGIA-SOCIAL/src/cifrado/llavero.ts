/**
 * La clave maestra, con versión (adaptado de 008):
 *   VIGIA_CLAVE_MAESTRA_ACTIVA=v<n>    con qué versión se envuelven las llaves nuevas;
 *   VIGIA_CLAVE_MAESTRA_V<n>=<base64>  una por versión (32 bytes); las anteriores siguen cargadas para abrir.
 * Se lee al usarse, nunca al importar. No hay clave por omisión en ningún entorno.
 */
import { decodificarBase64Estricta } from "./base64";
import { ErrorCifrado, ErrorClaveMaestraAusente } from "./errores";

export const LARGO_CLAVE = 32;
const VARIABLE_ACTIVA = "VIGIA_CLAVE_MAESTRA_ACTIVA";
const PREFIJO = "VIGIA_CLAVE_MAESTRA_V";
/** Versiones acotadas para que un `kid` ajeno no meta texto largo en un mensaje. */
const NOMBRE = /^VIGIA_CLAVE_MAESTRA_V([1-9][0-9]{0,5})$/;
const VERSION = /^v[1-9][0-9]{0,5}$/;

export interface Llavero {
  readonly activa: string;
  readonly claves: ReadonlyMap<string, Buffer>;
}

/** La clave de esa versión; sin ella es un fallo de configuración, no del sobre. */
export function claveDe(llavero: Llavero, version: string): Buffer {
  const clave = llavero.claves.get(version);
  if (!clave) throw new ErrorClaveMaestraAusente(`La clave maestra ${version} no está cargada.`);
  return clave;
}

export const esVersion = (texto: string): boolean => VERSION.test(texto);

function leerClave([nombre, valor]: readonly [string, string]): readonly [string, Buffer] {
  const numero = NOMBRE.exec(nombre)?.[1];
  if (!numero) throw new ErrorCifrado(`Hay una variable ${PREFIJO}… con un nombre que no es ${PREFIJO}<n>.`);
  const bytes = decodificarBase64Estricta(valor);
  if (!bytes || bytes.length !== LARGO_CLAVE) {
    throw new ErrorCifrado(`La clave maestra v${numero} no es base64 estricta de ${LARGO_CLAVE} bytes.`);
  }
  return [`v${numero}`, bytes];
}

/** El llavero del entorno. Falla cerrado. Una variable vacía no se carga. */
export function obtenerLlavero(entorno: Readonly<Record<string, string | undefined>> = process.env): Llavero {
  const activa = entorno[VARIABLE_ACTIVA]?.trim() ?? "";
  if (!esVersion(activa)) {
    throw new ErrorCifrado(`Falta ${VARIABLE_ACTIVA} o no es «v» y un número desde 1 (por ejemplo «v1»).`);
  }
  const claves = new Map(
    Object.entries(entorno)
      .filter(([nombre]) => nombre.startsWith(PREFIJO))
      .map(([nombre, valor]) => [nombre, valor?.trim() ?? ""] as const)
      .filter(([, valor]) => valor !== "")
      .sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true }))
      .map(leerClave),
  );
  if (!claves.has(activa)) {
    throw new ErrorCifrado(`Falta la clave de la versión activa (${PREFIJO}${activa.slice(1)}).`);
  }
  return { activa, claves };
}
