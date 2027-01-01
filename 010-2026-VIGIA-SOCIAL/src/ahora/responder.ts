/** Contesta una pregunta sugerida. La respuesta y los datos salen de los mismos conteos. Solo lee. */
import type { Transaccion } from "@/db/con-cliente";
import type { RespuestaAhora } from "@/pantallas/contrato/ahora";
import { leerAjusteIlegible } from "./ajuste";
import { cargar, type OpcionesAhora } from "./cargar";
import { cargaDe, type CargaAhora } from "./leer-ahora";
import { responder } from "./respuestas";

export type RespuestaSugerida =
  | { readonly tipo: "respondida"; readonly respuesta: RespuestaAhora; readonly carga: CargaAhora }
  /** No está en el catálogo: la ruta responde 400. */
  | { readonly tipo: "no_reconocida" };

export async function responderSugerida(
  tx: Transaccion,
  { opcionId, ...o }: OpcionesAhora & { readonly opcionId: string },
): Promise<RespuestaSugerida> {
  const cargado = await cargar(tx, o);
  const respuesta = responder(cargado.resumen, { opcionId, lectura: cargado.lectura });
  if (!respuesta) return { tipo: "no_reconocida" };
  const ajuste = await leerAjusteIlegible(tx, o.entorno, cargado.resumen.configurado);
  return { tipo: "respondida", respuesta, carga: cargaDe(cargado, ajuste) };
}
