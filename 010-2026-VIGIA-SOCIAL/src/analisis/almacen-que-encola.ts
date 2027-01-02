/**
 * El almacén de lectura, con un borrado que antes cuenta. En la misma transacción encola lo vencido que nunca entró,
 * borra y corta el vínculo de lo borrado: así lo que se fue sin analizar queda como `vencida`. El plazo manda sobre el
 * conteo: si contar falla, se borra igual y se dice.
 */
import { crearAlmacenBase, type DepsAlmacenBase } from "@/lectura/almacen-base";
import type { Almacen } from "@/lectura/almacen";
import { datosDeError } from "@/lectura/registro-de-error";
import type { Registro } from "@/registro/log";
import { vencer } from "./barrido";
import { pedirCandado } from "./candado";
import { encolarVencidas } from "./encolar";
import { crearEsperaUnica, esperandoPoco, type EsperaUnica } from "./espera-unica";

export interface DepsAlmacenQueEncola extends DepsAlmacenBase {
  /** La del cliente, IANA. */
  readonly zona: string;
  readonly registro: Registro;
  /** La de la vuelta: vencida, se borra sin volver a esperar para contar. */
  readonly espera?: EsperaUnica;
}

/** El borrado salta lo que otro tenga tomado y sigue con la que venza después: se encola con holgura. */
const HOLGURA = 2;

export function crearAlmacenQueEncola(
  { zona, registro, espera = crearEsperaUnica(), ...deps }: DepsAlmacenQueEncola,
): Almacen {
  const base = crearAlmacenBase(deps);

  const contando = (maximo: number): Almacen =>
    crearAlmacenBase({
      ...deps,
      enTransaccion: (fn) =>
        esperandoPoco(deps.enTransaccion)(async (tx) => {
          if (!(await pedirCandado(tx))) return fn(tx);
          const ahora = deps.ahora();
          const tope = maximo * HOLGURA;
          await encolarVencidas(tx, { ahora, maximo: tope });
          const borrado = await fn(tx);
          await vencer(tx, { ahora, zona, maximo: tope });
          return borrado;
        }),
    });

  return Object.freeze({
    ...base,
    borrarVencido: async (maximo: number) => {
      if (!espera.vencio()) {
        try {
          return await contando(maximo).borrarVencido(maximo);
        } catch (error) {
          espera.anotar(error);
          // Antes del respaldo: si ese también falla, este sería el motivo perdido.
          registro.error("no se pudo contar lo que se borra", { cliente: deps.clienteId, ...datosDeError(error) });
        }
      }
      const borrado = await base.borrarVencido(maximo);
      registro.error("se borró lo vencido sin contarlo", { cliente: deps.clienteId });
      return borrado;
    },
  });
}
