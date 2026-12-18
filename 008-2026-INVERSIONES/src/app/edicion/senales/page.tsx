import { exigirDueno } from "@/auth/sesion";
import { db } from "@/lib/db";
import { SinBase, esErrorDeBase, registrarFalloDeBase } from "../../_comun/sin-base";
import { PaginaEdicion } from "../Pagina";
import { datosEdicionSenales } from "./datos";
import { FormularioSenales } from "./FormularioSenales";
import { Historia, Vigente } from "./Informacion";
import { TEXTOS_SENALES } from "./textos-senales";
import type { DatosEdicionSenales } from "./tipos-senales";
import "./senales.css";

// Lee la base en cada visita: las versiones cambian.
export const dynamic = "force-dynamic";

interface Props {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/** /edicion/senales · los umbrales de las señales del simulador, solo del dueño (la familia recibe 404 antes de leer nada). */
export default async function PaginaEdicionSenales({ searchParams }: Props) {
  let datos: DatosEdicionSenales;
  try {
    await exigirDueno();
    datos = await datosEdicionSenales(db, (await searchParams).guardada);
  } catch (error) {
    if (!esErrorDeBase(error)) throw error;
    registrarFalloDeBase("edicion-senales", error);
    return <SinBase />;
  }
  return (
    <PaginaEdicion seccion="configuracion" titulo={TEXTOS_SENALES.TITULO} volver={{ href: "/operar", texto: TEXTOS_SENALES.VER_OPERAR }}>
      <Vigente datos={datos} />
      <FormularioSenales datos={datos} />
      <Historia datos={datos} />
    </PaginaEdicion>
  );
}
