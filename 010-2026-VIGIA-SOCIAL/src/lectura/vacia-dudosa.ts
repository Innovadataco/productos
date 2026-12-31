/**
 * Una `data` vacía cuyo gasto quedó dudoso (lo que X dijo no cuadra) no es «no hay nada más»: tratarla como el
 * final daría por leído lo que nunca llegó, sin avisar. El conector no lo dice; se sabe por cómo cerró la reserva.
 */
import type { ContadorGasto } from "@/x/contador";
import { ErrorXRespuestaInvalida } from "@/x/errores";
import type { PaginaLeida } from "@/x/leer";

export function vigilarVacias(base: ContadorGasto) {
  let dudosa = false;
  const contador: ContadorGasto = {
    async reservar(peorCaso, clase) {
      dudosa = false;
      const reserva = await base.reservar(peorCaso, clase);
      if (reserva === null) return null;
      return {
        confirmar: (costo) => reserva.confirmar(costo),
        liberar: () => reserva.liberar(),
        darPorGastado: () => ((dudosa = true), reserva.darPorGastado()),
      };
    },
  };
  /** Se llama con cada página, antes de usarla. */
  const exigirEntendida = (p: PaginaLeida): void => {
    const vacia = p.publicaciones.length === 0 && p.descartadas === 0 && p.fin === "x_no_da_mas";
    if (dudosa && vacia) throw new ErrorXRespuestaInvalida();
  };
  return { contador, exigirEntendida };
}
