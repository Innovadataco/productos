import { exigirDueno } from "@/auth/sesion";
import { db } from "@/lib/db";
import { SinBase, esErrorDeBase, registrarFalloDeBase } from "../_comun/sin-base";
import { datosMiPlan } from "./datos";
import { MiPlan } from "./MiPlan";
import type { DatosMiPlan } from "./tipos";

// Lee la base en cada visita: la versión vigente y la última cambian con cada guardado.
export const dynamic = "force-dynamic";

interface Props {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/** El número de la versión recién guardada, solo si el query es un entero corto (nunca se repite un texto ajeno). */
const versionGuardada = (v: string | string[] | undefined): number | null => (typeof v === "string" && /^\d{1,9}$/.test(v) ? Number(v) : null);

/** /mi-plan · el plan en palabras del dueño, solo suyo (la familia recibe 404 antes de leer nada). Leer no escribe. */
export default async function PaginaMiPlan({ searchParams }: Props) {
  let datos: DatosMiPlan;
  try {
    await exigirDueno();
    datos = await datosMiPlan(db);
  } catch (error) {
    if (!esErrorDeBase(error)) throw error;
    registrarFalloDeBase("mi-plan", error);
    return <SinBase />;
  }
  return <MiPlan datos={datos} guardada={versionGuardada((await searchParams).guardada)} />;
}
