/** La cifra diaria de seguidores de la cuenta propia: como mucho una llamada por día UTC. */
import type { ContadorGasto } from "@/x/contador";
import { ErrorXRespuestaInvalida } from "@/x/errores";
import { quienEntro } from "@/x/leer";
import { conRenovacion, crearLector, type DepsFuente } from "./leer-fuente";
import { sinFrenar } from "./sin-frenar";

async function unaVezAlDia(d: DepsFuente, contador: ContadorGasto): Promise<void> {
  const dia = d.ahora().toISOString().slice(0, 10);
  if ((await d.almacen.leerRelectura()).seguidoresDia === dia) return;
  // Antes de llamar: falle o muera el proceso, no se vuelve a pedir ese día.
  await d.almacen.guardarRelectura(d.turnoId, { seguidoresDia: dia });
  const cuenta = await conRenovacion(d.sesion, () =>
    quienEntro(crearLector(d, contador, { intentos: 1 }), d.x.senal),
  );
  if (cuenta.id !== d.sesion.vigente().cuenta.id) throw new ErrorXRespuestaInvalida();
  const { seguidores } = cuenta;
  if (seguidores === null) return;
  await d.almacen.guardarRelectura(d.turnoId, { seguidores: { dia, leidaEn: d.ahora(), seguidores } });
}

export const leerSeguidores = (d: DepsFuente, contador: ContadorGasto): Promise<void> =>
  sinFrenar(d, "los seguidores", () => unaVezAlDia(d, contador));
