/** Por dónde sale un mensaje. Hoy solo hay un canal simulado y solo en desarrollo: nadie debe creer que se avisa. */
import { ErrorMostrable } from "@/errores";

export interface Mensaje {
  readonly numero: string;
  readonly texto: string;
}

export type Respuesta =
  | { readonly tipo: "enviado" }
  /** `definitivo`: reintentar no sirve. */
  | { readonly tipo: "no_salio"; readonly definitivo: boolean }
  | { readonly tipo: "no_se_sabe" };

export interface Canal {
  /** Con él se guarda en la base: cada canal estrena aparte. */
  readonly nombre: "simulado";
  enviar(mensaje: Mensaje, senal: AbortSignal): Promise<Respuesta>;
}

export const VARIABLE_CANAL = "VIGIA_AVISO_CANAL";

/** No abre red ni escribe el número ni el texto. */
const simulado: Canal = Object.freeze({ nombre: "simulado", enviar: async () => ({ tipo: "enviado" }) as const });

export function canalDesde(entorno: Readonly<Record<string, string | undefined>>): Canal {
  const pedido = entorno[VARIABLE_CANAL];
  if (!pedido) throw new ErrorMostrable(`Falta ${VARIABLE_CANAL}: no se envía ningún aviso.`);
  // Sin repetir lo escrito.
  if (pedido !== "simulado") throw new ErrorMostrable(`${VARIABLE_CANAL} no vale: hoy solo existe «simulado».`);
  if (entorno.VIGIA_ENTORNO !== "desarrollo") {
    throw new ErrorMostrable(`${VARIABLE_CANAL}=simulado exige VIGIA_ENTORNO=desarrollo: así no se avisa a nadie.`);
  }
  return simulado;
}
