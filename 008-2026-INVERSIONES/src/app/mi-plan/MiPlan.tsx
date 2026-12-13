/**
 * La pantalla /mi-plan (componente del servidor): el aviso de propuesta y la parte editable (guardar todo, los generales y una
 * fila por especie). Los formularios son de cliente y no envían nada hasta el clic en «Guardar»; aquí no hay ninguna escritura.
 */
import { PaginaEdicion } from "../edicion/Pagina";
import { fecha } from "../edicion/textos";
import { PlanEditable } from "./PlanEditable";
import { TEXTOS_MI_PLAN as T } from "./textos";
import type { DatosMiPlan } from "./tipos";
import "./mi-plan.css";

export function MiPlan({ datos, guardada }: { readonly datos: DatosMiPlan; readonly guardada: number | null }) {
  const hayPropuesta = datos.generalesOrigen === "PROPUESTA" || datos.especies.some((e) => e.origen === "PROPUESTA");
  return (
    <PaginaEdicion seccion="mi-plan" titulo={T.TITULO} volver={{ href: "/plan", texto: "Ver el plan vigente" }} atajos={false}>
      <div className="mi-plan">
        <p>{T.INTRO}</p>
        {guardada !== null ? <p className="nota mi-plan-guardada" role="status">{T.GUARDADA(guardada)}</p> : null}
        {datos.estado === "SIN_PLAN" ? <p className="nota aviso">{T.SIN_PLAN}</p> : null}
        {datos.programada ? <p className="nota aviso">{T.PROGRAMADA(datos.programada.numero, fecha(datos.programada.desde))}</p> : null}
        {hayPropuesta && datos.vigente ? <p className="nota aviso" role="status">{T.AVISO_PROPUESTA(datos.vigente.numero)}</p> : null}
        <PlanEditable datos={datos} />
        <p className="nota"><a href="/edicion/plan">{T.EDITOR_TECNICO}</a></p>
      </div>
    </PaginaEdicion>
  );
}
