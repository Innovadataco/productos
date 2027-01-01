/** El plazo lo pone quien envía, no el canal. Lanzar o no responder a tiempo es «no se sabe». */
import type { Registrar } from "@/agente/aviso-destino/abrir";
import type { Canal, Mensaje, Respuesta } from "./canal";

export const PLAZO_DEL_CANAL_MS = 10_000;

const NO_SE_SABE: Respuesta = Object.freeze({ tipo: "no_se_sabe" });

/** Solo la clase: el mensaje y el código de un error del canal pueden traer el número o el texto. */
export const claseDe = (error: unknown): string => (error instanceof Error ? error.constructor.name : typeof error);

export interface OpcionesDeEnvio {
  readonly registrar: Registrar;
  /** Solo ids. */
  readonly datos: Readonly<Record<string, string>>;
}

/** Nunca rechaza. */
export async function enviarConPlazo(
  canal: Canal,
  mensaje: Mensaje,
  { registrar, datos }: OpcionesDeEnvio,
): Promise<Respuesta> {
  const corte = new AbortController();
  let temporizador: ReturnType<typeof setTimeout> | undefined;
  const vencido = new Promise<Respuesta>((resolver) => {
    temporizador = setTimeout(() => {
      corte.abort();
      resolver(NO_SE_SABE);
    }, PLAZO_DEL_CANAL_MS);
  });
  try {
    // La función asíncrona convierte en rechazo lo que el canal lance sin promesa.
    const envio = (async () => canal.enviar(mensaje, corte.signal))();
    return await Promise.race([envio, vencido]);
  } catch (error) {
    registrar("aviso_canal_fallo", { ...datos, error: claseDe(error) });
    return NO_SE_SABE;
  } finally {
    clearTimeout(temporizador);
  }
}
