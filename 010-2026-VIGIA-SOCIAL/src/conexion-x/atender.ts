/** Una ronda del agente para un cliente. Cada paso falla solo: ni frena a los demás ni tumba a quien llama. */
import { claseDe } from "./comun";
import type { DepsIdentificar } from "./deps";
import { identificar } from "./identificar";
import { retirarPendientes } from "./retirar-pendientes";

type Paso = readonly [string, (d: DepsIdentificar) => Promise<unknown>];

/** En este orden: lo que se aparta o se rechaza al identificar se retira en la misma ronda. */
const PASOS: readonly Paso[] = [
  ["apartar", (d) => d.almacen.apartarVencidas()],
  ["identificar", identificar],
  ["retirar", retirarPendientes],
];

export async function atenderConexiones(d: DepsIdentificar): Promise<void> {
  for (const [paso, ejecutar] of PASOS) {
    try {
      await ejecutar(d);
    } catch (error) {
      d.registro.error("falló un paso de la conexión con X", { paso, error: claseDe(error) });
    }
  }
}
