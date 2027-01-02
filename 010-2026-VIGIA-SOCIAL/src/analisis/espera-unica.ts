/**
 * Una sola espera por cliente y vuelta. Varios pasos del borrado piden el mismo candado: si otro lo retiene, esperar en
 * cada uno atrasa a los clientes que siguen. Tras la primera espera vencida no se vuelve a pedir hasta la otra vuelta.
 */
import { esCandadoOcupado, ponerPlazoDeCandado } from "@/db/candado-ocupado";
import type { EnTransaccion } from "@/gasto/transaccion";

export interface EsperaUnica {
  readonly vencio: () => boolean;
  /** Cualquier otro error no cuenta. */
  readonly anotar: (error: unknown) => void;
}

/** La misma transacción, esperando poco: con el plazo del rol vencería antes ella, y no se sabría que fue el candado. */
export const esperandoPoco = (enTransaccion: EnTransaccion): EnTransaccion => (fn) =>
  enTransaccion(async (tx) => {
    await ponerPlazoDeCandado(tx);
    return fn(tx);
  });

export function crearEsperaUnica(): EsperaUnica {
  let vencida = false;
  return Object.freeze({
    vencio: () => vencida,
    anotar: (error: unknown) => {
      vencida ||= esCandadoOcupado(error);
    },
  });
}
