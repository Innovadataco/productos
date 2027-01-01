/**
 * La comprobación de la clave maestra: un texto fijo sellado con cada versión. Abrirlo demuestra que la clave
 * cargada es la misma con la que se creó. El AAD es propio: ni una llave de cliente ni un dato sirven en su lugar.
 */
import { ErrorCifrado } from "./errores";
import { claveDe, type Llavero } from "./llavero";
import { cifrar, descifrar, esSobre, type Sobre } from "./sobre";

const TEXTO = "vs010 comprobación de la clave maestra";

const aad = (version: string): string => `vs010|clave_maestra|${version}`;

export const sellarComprobacion = (version: string, llavero: Llavero): Sobre =>
  cifrar(Buffer.from(TEXTO, "utf8"), aad(version), claveDe(llavero, version), version);

/** `false` si no abre. Si la versión no está cargada lanza: eso no dice nada de la clave. */
export function abreComprobacion(version: string, sobre: unknown, llavero: Llavero): boolean {
  const clave = claveDe(llavero, version);
  if (!esSobre(sobre) || sobre.kid !== version) return false;
  try {
    return descifrar(sobre, aad(version), clave).toString("utf8") === TEXTO;
  } catch (error) {
    if (error instanceof ErrorCifrado) return false;
    throw error;
  }
}
