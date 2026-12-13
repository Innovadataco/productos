import { exigirDueno } from "@/auth/sesion";
import { db } from "@/lib/db";
import { SinBase, esErrorDeBase, registrarFalloDeBase } from "../../_comun/sin-base";
import { PaginaEdicion } from "../Pagina";
import { datosEdicionDecretos } from "./datos";
import { FormularioDecreto } from "./FormularioDecreto";
import { Historial } from "./Historial";
import { TEXTOS_DECRETOS } from "./textos-decretos";
import type { DatosEdicionDecretos } from "./tipos-decretos";
import "./decretos.css";

// Lee la base en cada visita: las versiones cambian.
export const dynamic = "force-dynamic";

interface Props {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * /edicion/decretos · registrar un decreto de dividendo y ver el historial de sus versiones, solo del dueño (la familia
 * recibe 404 antes de leer nada). ?cargar= abre un decreto ya guardado para su versión siguiente; ?guardada= avisa que se guardó.
 */
export default async function PaginaEdicionDecretos({ searchParams }: Props) {
  let datos: DatosEdicionDecretos;
  try {
    await exigirDueno();
    datos = await datosEdicionDecretos(db, await searchParams);
  } catch (error) {
    if (!esErrorDeBase(error)) throw error;
    registrarFalloDeBase("edicion-decretos", error);
    return <SinBase />;
  }
  return (
    <PaginaEdicion seccion="configuracion" titulo={TEXTOS_DECRETOS.TITULO} volver={{ href: "/edicion", texto: TEXTOS_DECRETOS.VOLVER }}>
      <div className="decretos">
        <FormularioDecreto datos={datos} />
        <Historial datos={datos} />
      </div>
    </PaginaEdicion>
  );
}
