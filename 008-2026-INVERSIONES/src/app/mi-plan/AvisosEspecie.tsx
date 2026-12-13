/** Los avisos de una especie antes de los campos: propuesta, sin reglas (B6), lo conservado, lo «por definir» y la versión programada. */
import { MENSAJES } from "../edicion/textos";
import { Conservadas } from "./Conservadas";
import { sinReglasDeEspecie } from "./formulario";
import { TEXTOS_MI_PLAN as T } from "./textos";
import type { EspecieMiPlan, FilaFormulario } from "./tipos";

interface Props {
  readonly especie: EspecieMiPlan;
  readonly fila: FilaFormulario;
  readonly bloqueada: boolean;
}

export function AvisosEspecie({ especie, fila, bloqueada }: Props) {
  const sinReglas = sinReglasDeEspecie(fila) && especie.conservadas.length === 0;
  const pendientes = fila.comprar === null || fila.vender === null || fila.hastaPorDefinir;
  return (
    <>
      {especie.origen === "PROPUESTA" ? <p className="nota aviso">{T.PROPUESTA_FILA}</p> : null}
      {sinReglas ? <p className="nota" role="status">{T.SIN_REGLAS}</p> : null}
      {sinReglas && especie.otrasReglas === 0 ? <p className="nota aviso" role="status">{MENSAJES["PLAN_SIN_NINGUNA"]}</p> : null}
      <Conservadas reglas={especie.conservadas} />
      {pendientes ? <p className="nota aviso">{T.FALTA_DEFINIR}</p> : null}
      {bloqueada ? <p className="nota aviso">{MENSAJES["PLAN_PROGRAMADO"]}</p> : null}
    </>
  );
}
