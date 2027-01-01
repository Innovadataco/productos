/** La línea de «Ahora» cuando un ajuste guardado no se puede leer. No dice cuál, y nunca salen las dos. */
import type { Transaccion } from "@/db/con-cliente";
import type { AjusteIlegible } from "@/pantallas/contrato/ahora";
import { rigeLoHabitual } from "@/parametros/leer";
import { revisarParametros, type Ilegible } from "@/parametros/revisar";

/** `analiza`: si hoy se están analizando sus menciones (temas y nombres cargados). */
export function ajusteIlegible(ilegibles: readonly Ilegible[], analiza: boolean): AjusteIlegible | undefined {
  if (!ilegibles.some(({ clave }) => rigeLoHabitual(clave))) return undefined;
  return analiza ? "con_valor_habitual" : "sin_analisis";
}

export async function leerAjusteIlegible(
  tx: Transaccion,
  entorno: Readonly<Record<string, string | undefined>> | undefined,
  analiza: boolean,
): Promise<AjusteIlegible | undefined> {
  return ajusteIlegible(await revisarParametros(tx, entorno), analiza);
}
