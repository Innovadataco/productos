/**
 * Lo que el conector le pide al contador de gasto del cliente (regla dura 7: sin saldo no sale), y qué
 * tarifa de X aplica a cada lectura. El contador real vive fuera de `src/x/`.
 */
import type { AjustesX } from "./parametros";
import type { RutaLectura } from "./transporte";

export interface Reserva {
  /** X cobró esto. */
  confirmar(costoMicroUsd: number): Promise<void>;
  /** X no cobró. */
  liberar(): Promise<void>;
  /** No se sabe si X cobró: cierra por el peor caso. */
  darPorGastado(): Promise<void>;
}

/** Contra qué tope cuenta una reserva: lo propio de la cuenta tiene el suyo, además del total del ciclo. */
export type ClaseDeGasto = "propio" | "menciones";

/**
 * Contrato del contador real: una reserva abierta cuenta como gastada, y como gasto dudoso del día en que se
 * abrió. Si el proceso muere o el cierre falla, el saldo no se recupera solo.
 */
export interface ContadorGasto {
  /** `null`: no hay saldo. Quien reserva dice siempre de qué clase es. */
  reservar(peorCasoMicroUsd: number, clase: ClaseDeGasto): Promise<Reserva | null>;
}

export interface CuentaPropia {
  readonly id: string;
  /** Si falta, se toma que no lo es: tarifa alta. */
  readonly esDuenoDeLaApp?: boolean;
}

export interface Tarifa {
  /** Por cada publicación. */
  readonly publicacion: number;
  /** Por cada usuario, también los que llegan por expansión (por verificar si la propia los cubre). */
  readonly usuario: number;
}

/** La tarifa propia solo si consta todo; ante la duda, la alta: reservar de menos saltaría el corte. */
export function tarifaDe(ruta: RutaLectura, cuenta: CuentaPropia | undefined, a: AjustesX): Tarifa {
  const propia =
    cuenta?.esDuenoDeLaApp === true &&
    (ruta === `/2/users/${cuenta.id}/tweets` || ruta === `/2/users/${cuenta.id}/mentions`);
  return Object.freeze({
    publicacion: propia ? a.tarifaPropiaMicroUsd : a.tarifaPublicacionMicroUsd,
    usuario: a.tarifaUsuarioMicroUsd,
  });
}
