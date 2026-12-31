import type { Cuenta } from "./apoyo/contrato-contador";
import { contratoDelContador } from "./apoyo/contrato-contador";
import { crearContadorMemoria, type OpcionesMemoria } from "./apoyo/contador-memoria";

/** Cada memoria es un cliente aparte. */
function cuenta(o: OpcionesMemoria): Cuenta {
  const memoria = crearContadorMemoria({ ...o, gastoPrevio: null });
  return { contador: memoria.contador, registrarPrevio: async (micro) => memoria.registrarPrevio(micro) };
}

contratoDelContador("en memoria", async (ajustes) => ({ ...cuenta(ajustes), otra: cuenta(ajustes) }));
