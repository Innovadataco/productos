/** Las llaves de la app de X, del entorno. Con ellas se renuevan los permisos. */
import { Secreto } from "./secreto";
import type { CredencialesX } from "./transporte";

/** `null` si falta cualquiera de las dos: media credencial solo serviría para que X la rechace. */
export function leerAppX(entorno: Readonly<Record<string, string | undefined>>): CredencialesX | null {
  const idCliente = entorno.VIGIA_X_ID_CLIENTE?.trim();
  const secreto = entorno.VIGIA_X_SECRETO_CLIENTE?.trim();
  if (!idCliente || !secreto) return null;
  return Object.freeze({ idCliente, secreto: new Secreto(secreto) });
}
