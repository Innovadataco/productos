/** Lo que comparten los casos de uso al hablar con X y al anotar fallos. */
import { ErrorMostrable } from "@/errores";
import { confirmoTodo, retirar, type Autorizacion } from "@/x/oauth";
import type { AjustesX } from "@/x/parametros";
import type { CredencialesX, DependenciasX } from "@/x/transporte";

/** Espera corta entre reintentos: enviar y retirar tienen que caber en el turno. */
export const AJUSTES_OAUTH = Object.freeze({ esperaMaximaMs: 5_000 });

export const ajustesOAuth = (propios?: Partial<AjustesX>): Partial<AjustesX> => ({ ...propios, ...AJUSTES_OAUTH });

/** Antes de cada nuevo intento de guardar: una base que reinicia tarda segundos. */
export const ESPERAS_GUARDADO_MS: readonly number[] = Object.freeze([1_000, 5_000, 20_000]);

/** `undefined`: fallaron todos y NO se sabe si quedó escrito. La operación tiene que ser repetible. */
export async function conReintentos<T>(
  d: { readonly x: DependenciasX },
  esperas: readonly number[],
  operacion: () => Promise<T>,
  alFallar: (error: unknown) => void,
): Promise<T | undefined> {
  for (const espera of [0, ...esperas]) {
    if (espera > 0) await d.x.esperar(espera);
    try {
      return await operacion();
    } catch (error) {
      alFallar(error);
    }
  }
  return undefined;
}

/** Lo único de un error que va al registro: su mensaje y su causa pueden traer secretos. */
export const claseDe = (error: unknown): string => (error instanceof Error ? error.constructor.name : typeof error);

/** `true`: X confirmó el retiro de los dos. Sin comprobarlo: quien llama deja dicho que hay que revisar en X. */
export async function retirarTokens(
  d: { readonly x: DependenciasX; readonly ajustesX?: Partial<AjustesX> },
  app: CredencialesX,
  tokens: Pick<Autorizacion, "acceso" | "renovacion">,
): Promise<boolean> {
  return confirmoTodo(await retirar(app, tokens, d.x, ajustesOAuth(d.ajustesX)));
}

/** Antes de llamar a X: todas las piezas son del mismo cliente, o no se llama. */
export function exigirMismoCliente(...piezas: ReadonlyArray<{ readonly clienteId: string }>): void {
  const [primera, ...resto] = piezas;
  if (!primera?.clienteId || resto.some((p) => p.clienteId !== primera.clienteId)) {
    throw new ErrorMostrable("Las piezas de la conexión con X no son del mismo cliente.");
  }
}

/** El aviso de cada corte o abandono. Sin datos de la cuenta. */
export function avisarCorte(
  d: { readonly registro: { warn(mensaje: string, datos?: Record<string, string>): void } },
  mensaje: string,
  corte: { readonly id: string; readonly motivo: string } | undefined,
): void {
  if (corte) d.registro.warn(mensaje, { autorizacion: corte.id, motivo: corte.motivo });
}
