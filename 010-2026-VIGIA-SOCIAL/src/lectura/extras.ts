/** Lo que se lee después de las fuentes. Ninguno de los dos sube sus fallas: la pausa es de las fuentes. */
import type { ContadorGasto } from "@/x/contador";
import { esperaDeExtras } from "./estado-extras";
import { leerCifras } from "./leer-cifras";
import type { DepsFuente } from "./leer-fuente";
import { leerSeguidores } from "./seguidores";

export async function leerExtras(d: DepsFuente, contador: ContadorGasto): Promise<void> {
  const { extrasNoAntesDe } = await d.almacen.leerRelectura();
  const espera = esperaDeExtras(extrasNoAntesDe, d.ahora());
  if (espera !== null) {
    // Como la pausa común: el recorte se guarda, o el tope se correría en cada ciclo.
    if (espera.getTime() !== extrasNoAntesDe?.getTime()) {
      await d.almacen.guardarRelectura(d.turnoId, { extrasNoAntesDe: espera });
    }
    return;
  }
  if (await leerSeguidores(d, contador)) await leerCifras(d, contador);
}
