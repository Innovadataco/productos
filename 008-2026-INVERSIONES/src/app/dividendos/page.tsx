import type { Metadata } from "next";
import { exigirDueno } from "@/auth/sesion";
import { db } from "@/lib/db";
import { fechaEnBogota } from "@/precios/horario";
import { SinBase, esErrorDeBase, registrarFalloDeBase } from "../_comun/sin-base";
import { datosDividendos, datosEsperados } from "./datos";
import { Dividendos } from "./Dividendos";
import { horizonteDe } from "./parametros";
import { TITULO } from "./textos-dividendos";
import type { SeccionEsperadosVista } from "./serializar-esperados";
import type { VistaDividendos } from "./tipos";

// Lee la base en cada visita: lo cobrado, lo decretado y lo de Yahoo cambian con cada carga y con cada captura.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: TITULO };

interface Props {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * /dividendos · lo cobrado, lo decretado y el historial de Yahoo, SOLO del dueño: `exigirDueno` va ANTES de leer nada (sin sesión, redirige a
 * /ingresar; un familiar recibe 404, como en /edicion/*). El horizonte de la proyección sale de `?h=` (lo desconocido, 1 año). Un fallo de la base
 * se muestra como en las otras pantallas; otro error se propaga. Los esperados se leen DESPUÉS de exigir al dueño y aparte: un fallo suyo es un texto en su sección
 * (datosEsperados no lanza) y la familia no los lee ni los ve.
 */
export default async function PaginaDividendos({ searchParams }: Props) {
  let vista: VistaDividendos;
  let esperados: SeccionEsperadosVista;
  try {
    await exigirDueno();
    const hoy = fechaEnBogota(new Date());
    vista = await datosDividendos(db, hoy, horizonteDe((await searchParams).h));
    esperados = await datosEsperados(db, hoy);
  } catch (error) {
    if (!esErrorDeBase(error)) throw error;
    registrarFalloDeBase("dividendos", error);
    return <SinBase />;
  }
  return <Dividendos vista={vista} esperados={esperados} />;
}
