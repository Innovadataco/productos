/**
 * Configuración de las llaves de acceso (§2.1): VIGIA_RP_ID y VIGIA_ORIGEN. No hay omisión en ningún entorno. Si falta,
 * se dice cuál; si está y no sirve, lanza nombrando la variable y nunca su valor. La usan la web y los comandos.
 */
import { ErrorMostrable } from "@/errores";

type Variable = "VIGIA_RP_ID" | "VIGIA_ORIGEN";

export type ConfiguracionDeAcceso =
  | Readonly<{ estado: "lista"; rpId: string; origen: string }>
  | Readonly<{ estado: "falta"; variables: readonly Variable[] }>;

const HOST_LOCAL = "localhost";
/** Una etiqueta de dominio en ASCII y minúsculas: sin guion al borde y con 63 como máximo. */
const ETIQUETA = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const LARGO_MAXIMO_DE_DOMINIO = 253;

/** Un nombre de dominio, no una IP: la última etiqueta de una IPv4 es un número, y la IPv6 lleva `:`. */
function esDominio(nombre: string): boolean {
  const etiquetas = nombre.split(".");
  return (
    nombre.length <= LARGO_MAXIMO_DE_DOMINIO &&
    etiquetas.every((etiqueta) => ETIQUETA.test(etiqueta)) &&
    !/^\d+$/.test(etiquetas.at(-1) ?? "")
  );
}

/** El host del origen. `new URL(v).origin === v` descarta barra, ruta, usuario, puerto de omisión y sin convertir. */
function leerHost(origen: string): string {
  const url = URL.canParse(origen) ? new URL(origen) : null;
  const seguro = url?.protocol === "https:" || (url?.protocol === "http:" && url.hostname === HOST_LOCAL);
  if (url && url.origin === origen && seguro && esDominio(url.hostname)) return url.hostname;
  throw new ErrorMostrable(
    "VIGIA_ORIGEN inválido: debe ser un origen https (o http solo en localhost), con nombre de dominio y sin barra final",
  );
}

function exigirRpId(rpId: string): void {
  if (esDominio(rpId) && (rpId.includes(".") || rpId === HOST_LOCAL)) return;
  throw new ErrorMostrable("VIGIA_RP_ID inválido: debe ser un dominio en minúsculas, sin puerto ni punto final, o localhost");
}

/** Lanza si un valor presente no sirve, aunque falte el otro. */
export function leerConfiguracionDeAcceso(env: Record<string, string | undefined>): ConfiguracionDeAcceso {
  const { VIGIA_RP_ID: rpId, VIGIA_ORIGEN: origen } = env;
  if (rpId) exigirRpId(rpId);
  const host = origen ? leerHost(origen) : null;
  if (!rpId || !origen || host === null) {
    const variables: Variable[] = [];
    if (!rpId) variables.push("VIGIA_RP_ID");
    if (!origen) variables.push("VIGIA_ORIGEN");
    return Object.freeze({ estado: "falta", variables: Object.freeze(variables) });
  }
  if (host !== rpId && !host.endsWith(`.${rpId}`)) {
    throw new ErrorMostrable("VIGIA_RP_ID no corresponde a VIGIA_ORIGEN: debe ser su host o un dominio que lo contenga");
  }
  return Object.freeze({ estado: "lista", rpId, origen });
}
