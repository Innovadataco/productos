/**
 * Lo que la web lee del entorno para conectar. Se lee al usarse y nunca lanza: algo mal escrito deja a «empezar» sin
 * configurar, pero no tumba el arranque, el estado ni desconectar.
 */
import { ErrorCifrado } from "@/cifrado/errores";
import { obtenerLlavero } from "@/cifrado/llavero";
import type { LlaveGuardada } from "@/cifrado/llave-vigente";
import { resolverParametro } from "@/parametros/leer";
import { leerAppX } from "@/x/app";
import type { AppX } from "@/x/transporte";
import { abrirCifradorDePermiso, type CifradorDePermiso } from "./cifrar-permiso";

type Entorno = Readonly<Record<string, string | undefined>>;

/** Tiene que coincidir exactamente con la registrada en X. */
const RUTA_DE_RETORNO = "/api/x/retorno";

export function appDeLaWeb(entorno: Entorno, origen: string): AppX | null {
  const llaves = leerAppX(entorno);
  return llaves && Object.freeze({ ...llaves, urlRetorno: `${origen}${RUTA_DE_RETORNO}` });
}

export function diaDeCicloDeLaWeb(entorno: Entorno): number | undefined {
  try {
    return resolverParametro("ciclo_x_dia", null, entorno).valor;
  } catch {
    return undefined;
  }
}

/** Los nombres de lo que falta o no sirve para conectar; nunca sus valores. */
export function faltaEnLaWeb(
  entorno: Entorno,
  hay: { readonly cifrador: boolean; readonly app: boolean; readonly dia: boolean },
): readonly string[] {
  const llaves = ["VIGIA_X_ID_CLIENTE", "VIGIA_X_SECRETO_CLIENTE"];
  const vacias = llaves.filter((nombre) => !entorno[nombre]?.trim());
  return [
    ...(hay.cifrador ? [] : ["clave maestra (VIGIA_CLAVE_MAESTRA_*) o llave del cliente"]),
    ...(hay.app ? [] : vacias.length > 0 ? vacias : llaves),
    ...(hay.dia ? [] : ["VIGIA_CICLO_X_DIA"]),
  ];
}

/** `null`: sin llave del cliente, sin clave maestra o con una que no la abre. */
export function cifradorDeLaWeb(
  clienteId: string,
  llave: LlaveGuardada | null,
  entorno: Entorno,
): CifradorDePermiso | null {
  if (!llave) return null;
  try {
    return abrirCifradorDePermiso({ clienteId, ...llave, llavero: obtenerLlavero(entorno) });
  } catch (error) {
    if (error instanceof ErrorCifrado) return null;
    throw error;
  }
}
