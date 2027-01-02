/**
 * El plazo de los candados de un comando y su traducción: si otra operación retiene lo que necesita, falla pronto, sin
 * cambiar nada, y se puede repetir.
 */
import { esCandadoOcupado } from "@/db/candado-ocupado";
import { ErrorComando } from "./errores";

export { ponerPlazoDeCandado } from "@/db/candado-ocupado";

export const CUENTAS_OCUPADAS =
  "Hay otra operación en curso sobre las cuentas: no se cambió nada. Repita en unos segundos. " +
  "Si vuelve a pasar, siga «Comando ocupado» en AGENTS.md.";

export async function traduciendoOcupado<T>(trabajo: () => Promise<T>, mensaje: string = CUENTAS_OCUPADAS): Promise<T> {
  try {
    return await trabajo();
  } catch (error) {
    if (!esCandadoOcupado(error)) throw error;
    throw new ErrorComando(mensaje);
  }
}
