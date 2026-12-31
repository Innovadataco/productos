/** Lo que se lee después de las fuentes. Ninguno de los dos sube sus fallas: la pausa es de las fuentes. */
import type { ContadorGasto } from "@/x/contador";
import { leerCifras } from "./leer-cifras";
import type { DepsFuente } from "./leer-fuente";
import { leerSeguidores } from "./seguidores";

export async function leerExtras(d: DepsFuente, contador: ContadorGasto): Promise<void> {
  const { extrasNoAntesDe } = await d.almacen.leerRelectura();
  if (extrasNoAntesDe !== null && d.ahora() < extrasNoAntesDe) return;
  if (await leerSeguidores(d, contador)) await leerCifras(d, contador);
}
