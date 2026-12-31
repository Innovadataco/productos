/** Una ronda del agente para un cliente. Cada paso falla solo: ni frena a los demás ni tumba a quien llama. */
import { avisarCorte, claseDe, exigirMismoCliente } from "./comun";
import type { DepsIdentificar } from "./deps";
import { identificar } from "./identificar";
import { retirarPendientes } from "./retirar-pendientes";

type Paso = readonly [string, (d: DepsIdentificar, senal?: AbortSignal) => Promise<unknown>];

async function apartar(d: DepsIdentificar): Promise<void> {
  exigirMismoCliente(d.almacen, d.cifrador);
  for (const corte of await d.almacen.apartarVencidas()) avisarCorte(d, "se cortó una conexión con X", corte);
}

/** En este orden: lo que se aparta o se rechaza al identificar se retira en la misma ronda. */
const PASOS: readonly Paso[] = [
  ["apartar", apartar],
  ["identificar", (d) => identificar(d)],
  ["retirar", retirarPendientes],
];

/** `senal` se mira entre pasos y entre filas: nunca corta un envío. */
export async function atenderConexiones(d: DepsIdentificar, senal?: AbortSignal): Promise<void> {
  for (const [paso, ejecutar] of PASOS) {
    if (senal?.aborted) return;
    try {
      await ejecutar(d, senal);
    } catch (error) {
      d.registro.error("falló un paso de la conexión con X", { paso, error: claseDe(error) });
    }
  }
}
