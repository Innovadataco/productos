/**
 * Borra lo vencido por lotes, para que cada sentencia quepa en su plazo. La pasada tiene un máximo: lo que no
 * alcance queda para la siguiente y se dice. No usa el turno: se puede llamar sola, aparte de la lectura.
 */
import type { Almacen, Borradas } from "./almacen";
import type { AjustesLectura } from "./tipos";

export interface ResultadoBorrado extends Borradas {
  /** El último lote salió lleno o se cortó: puede quedar algo vencido. */
  readonly quedan: boolean;
}

type AjustesBorrado = Pick<AjustesLectura, "borradoPorLote" | "borradoLotesPorPasada">;

const sumar = (a: Borradas, b: Borradas): Borradas => ({
  menciones: a.menciones + b.menciones,
  terceros: a.terceros + b.terceros,
  huellas: a.huellas + b.huellas,
});

function validar({ borradoPorLote, borradoLotesPorPasada }: AjustesBorrado): void {
  if (![borradoPorLote, borradoLotesPorPasada].every((n) => Number.isInteger(n) && n > 0)) {
    throw new RangeError("Los ajustes del borrado deben ser enteros mayores que cero");
  }
}

export async function borrarVencido(
  almacen: Pick<Almacen, "borrarVencido">,
  a: AjustesBorrado,
  /** Mirada entre lotes, para no alargar un apagado. La lectura no la pasa: borra antes de leer. */
  senal?: AbortSignal,
): Promise<ResultadoBorrado> {
  validar(a);
  let total: Borradas = { menciones: 0, terceros: 0, huellas: 0 };
  let quedan = true;
  for (let lotes = 0; quedan && lotes < a.borradoLotesPorPasada && !senal?.aborted; lotes += 1) {
    const lote = await almacen.borrarVencido(a.borradoPorLote);
    total = sumar(total, lote);
    quedan = Math.max(lote.menciones, lote.terceros, lote.huellas) >= a.borradoPorLote;
  }
  return { ...total, quedan };
}
