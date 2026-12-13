import { esSoloLectura } from "@/auth/roles";
import { exigirSesion } from "@/auth/sesion";
import { db } from "@/lib/db";
import { avisosCalendarioBvc } from "@/importacion/trii/aviso-calendario";
import { calendarioBvc } from "@/plan/lectura";
import { fechaEnBogota } from "@/precios/horario";
import { SinBase, esErrorDeBase, registrarFalloDeBase } from "../_comun/sin-base";
import { datosDeConciliacion, type DatosConciliacion } from "./conciliacion/datos";
import { datosOficiales } from "./datos";
import { DatosOficiales } from "./DatosOficiales";
import type { VistaDatosOficiales } from "./tipos";

// Lee la base en cada visita: las series cambian con cada carga y la frescura, con el día.
export const dynamic = "force-dynamic";

/**
 * /datos-oficiales (frente datos-oficiales-pantalla, C6a): las series oficiales del catálogo, en solo lectura para el
 * dueño y la familia. Revalida la sesión contra la base (D-014) ANTES de leer nada; sin sesión, `redirect` lanza y pasa.
 * El «hoy» es el día de Colombia y se calcula una sola vez: la lectura y la pantalla usan el mismo. Un fallo de la base
 * se muestra como en las otras pantallas; otro error se propaga. Las series y el panel se leen en paralelo. Al final, el panel plegado con el detalle de la conciliación
 * con A&V (antes la pantalla /conciliacion), que se abre si llega `?corte=`.
 */
interface Props {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function PaginaDatosOficiales({ searchParams }: Props) {
  let datos: VistaDatosOficiales;
  let conciliacion: DatosConciliacion;
  let corte: string | string[] | undefined;
  let soloLectura: boolean;
  let avisosCalendario: readonly string[];
  try {
    const usuario = await exigirSesion();
    soloLectura = esSoloLectura(usuario);
    corte = (await searchParams).corte;
    // Las series y el detalle de la conciliación (BORRADO de /conciliacion) no dependen una de otra: se leen a la vez. La conciliación
    // va en su propia lectura de solo lectura y el `?corte=` solo se acepta si es, tal cual, uno de los cortes cargados (datosDeConciliacion).
    const hoy = fechaEnBogota(new Date());
    [datos, conciliacion] = await Promise.all([datosOficiales(db, hoy), datosDeConciliacion(db, corte)]);
    // Solo el dueño importa: a la familia no se le avisa de algo que no puede arreglar. Misma lectura de calendario_bvc que la importación.
    avisosCalendario = soloLectura ? [] : avisosCalendarioBvc(hoy, (await calendarioBvc(db)).aniosCubiertos);
  } catch (error) {
    if (!esErrorDeBase(error)) throw error;
    registrarFalloDeBase("datos-oficiales", error);
    return <SinBase />;
  }
  return <DatosOficiales datos={datos} soloLectura={soloLectura} conciliacion={conciliacion} conciliacionAbierta={corte !== undefined} avisosCalendario={avisosCalendario} />;
}
