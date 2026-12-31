/** La cifra diaria de seguidores de la cuenta propia: como mucho una llamada por día UTC. */
import type { ContadorGasto } from "@/x/contador";
import { ErrorXRespuestaInvalida } from "@/x/errores";
import { quienEntro } from "@/x/leer";
import type { ContadorDe } from "./concepto";
import { rachaAlIntentar } from "./estado-extras";
import { conRenovacion, crearLector, type DepsFuente } from "./leer-fuente";
import { sinFrenar } from "./sin-frenar";
import { diaUtc } from "./ventana";

/** Falle o muera el proceso, no se vuelve a pedir ese día. Devuelve el día, o `null` si hoy ya se intentó. */
async function anotarIntento(d: DepsFuente): Promise<string | null> {
  const ahora = d.ahora();
  const dia = diaUtc(ahora);
  const e = await d.almacen.leerRelectura();
  if (e.seguidoresDia === dia) return null;
  const previo = {
    intentoDia: e.seguidoresDia,
    aciertoEn: e.seguidoresAciertoEn,
    sinAciertoDesde: e.seguidoresSinAciertoDesde,
  };
  const seguidoresSinAciertoDesde = rachaAlIntentar(previo, ahora);
  await d.almacen.guardarRelectura(d.turnoId, { seguidoresDia: dia, seguidoresSinAciertoDesde });
  return dia;
}

async function unaVezAlDia(d: DepsFuente, contador: ContadorGasto): Promise<void> {
  const dia = await anotarIntento(d);
  if (dia === null) return;
  const cuenta = await conRenovacion(d.sesion, () =>
    quienEntro(crearLector(d, contador, { intentos: 1 }), d.x.senal),
  );
  if (cuenta.id !== d.sesion.vigente().cuenta.id) throw new ErrorXRespuestaInvalida();
  const { seguidores } = cuenta;
  // Que X no los entregue no es una falla nuestra: corta la racha sin poner nada al día.
  if (seguidores === null) return d.almacen.guardarRelectura(d.turnoId, { seguidoresSinAciertoDesde: null });
  const leidaEn = d.ahora();
  await d.almacen.guardarRelectura(d.turnoId, {
    seguidores: { dia, leidaEn, seguidores },
    seguidoresAciertoEn: leidaEn,
    seguidoresSinAciertoDesde: null,
  });
}

export const leerSeguidores = (d: DepsFuente, contadorDe: ContadorDe): Promise<void> =>
  sinFrenar(d, "los seguidores", () => unaVezAlDia(d, contadorDe("propio")));
