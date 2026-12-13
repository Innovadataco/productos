"use client";
/** «Hasta (ese día incluido)»: solo se ve si la fila tiene un «No» o un «solo si» (o un plazo por definir). */
import { Campo, describir } from "../edicion/campos";
import { rigeLaFila } from "./formulario";
import { TEXTOS_MI_PLAN as T } from "./textos";
import type { CamposFila } from "./tipos";

export function HastaCampo({ id, fila, cambiar, error }: CamposFila) {
  if (!rigeLaFila(fila) && !fila.hastaPorDefinir) return null;
  return (
    <div className="edicion-rejilla">
      <Campo id={id("hasta")} etiqueta={T.ETIQUETAS.hasta} ayuda={T.AYUDA_HASTA} error={error("hasta")}>
        <input id={id("hasta")} type="date" value={fila.hasta} onChange={(e) => cambiar({ hasta: e.target.value, hastaPorDefinir: false })} {...describir(id("hasta"), true, error("hasta"))} />
      </Campo>
      {fila.hastaPorDefinir ? (
        <div className="edicion-campo">
          <p className="nota aviso">{T.HASTA_POR_DEFINIR}</p>
          <button type="button" className="edicion-agregar" onClick={() => cambiar({ hasta: "", hastaPorDefinir: false })}>{T.SIN_FECHA}</button>
        </div>
      ) : null}
    </div>
  );
}
