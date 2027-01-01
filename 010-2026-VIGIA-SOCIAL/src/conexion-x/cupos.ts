/** Los cupos de las rutas de X, aparte de los de acceso: X lento no ocupa la entrada. */
import "server-only";
import { crearCupo, type ConCupo } from "@/acceso/cupo";

/** Lo más que el navegador espera al volver de X; el canje sigue hasta terminar. */
export const PLAZO_DE_RETORNO_MS = 120_000;

type Cupos = Readonly<{ retorno: ConCupo; resto: ConCupo }>;
const DONDE = Symbol.for("vigia.x.cupos");

/** En el global, como los de acceso: con dos cargas del módulo habría dos contadores. */
function cuposDelProceso(): Cupos {
  const puestos = Reflect.get(globalThis, DONDE) as Cupos | undefined;
  if (puestos) return puestos;
  const nuevos: Cupos = Object.freeze({
    retorno: crearCupo({ plazoMs: PLAZO_DE_RETORNO_MS }),
    resto: crearCupo(),
  });
  Object.defineProperty(globalThis, DONDE, { value: nuevos });
  return nuevos;
}

export const { retorno: cupoDeRetorno, resto: cupoDeX } = cuposDelProceso();
