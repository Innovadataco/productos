"use client";
/** «Vender solo si…»: un precio (lo evalúa el sistema) o un texto (queda escrito y no se evalúa). */
import { Campo, describir } from "../edicion/campos";
import { TEXTOS_MI_PLAN as T } from "./textos";
import type { CamposFila } from "./tipos";

const E = T.ETIQUETAS;

function CamposDePrecio({ id, fila, cambiar, error }: CamposFila) {
  return (
    <>
      <Campo id={id("sentido")} etiqueta={E.sentido}>
        <select id={id("sentido")} value={fila.sentido} onChange={(e) => cambiar({ sentido: e.target.value as "BAJO" | "SOBRE" })}>
          <option value="BAJO">menor o igual que</option>
          <option value="SOBRE">mayor o igual que</option>
        </select>
      </Campo>
      <Campo id={id("nivel")} etiqueta={E.nivel} ayuda={T.AYUDA_NIVEL} error={error("soloSi.nivel")}>
        <input id={id("nivel")} type="text" inputMode="decimal" autoComplete="off" maxLength={64} value={fila.nivel} onChange={(e) => cambiar({ nivel: e.target.value })} {...describir(id("nivel"), true, error("soloSi.nivel"))} />
      </Campo>
      <Campo id={id("cantidad")} etiqueta={E.cantidad}>
        <select id={id("cantidad")} value={fila.cantidadModo} onChange={(e) => cambiar(e.target.value === "TODAS" ? { cantidadModo: "TODAS", cantidad: "" } : { cantidadModo: "NUMERO" })}>
          <option value="TODAS">Todas</option>
          <option value="NUMERO">Un número</option>
        </select>
      </Campo>
      {fila.cantidadModo === "NUMERO" ? (
        <Campo id={id("cuantas")} etiqueta={E.cuantas} error={error("soloSi.cantidad")}>
          <input id={id("cuantas")} type="text" inputMode="numeric" autoComplete="off" maxLength={32} value={fila.cantidad} onChange={(e) => cambiar({ cantidad: e.target.value })} {...describir(id("cuantas"), false, error("soloSi.cantidad"))} />
        </Campo>
      ) : null}
    </>
  );
}

export function SoloSiCampos(campos: CamposFila) {
  const { id, fila, cambiar, error } = campos;
  return (
    <fieldset className="mi-plan-solo-si">
      <legend>Vender solo si…</legend>
      <div className="edicion-rejilla">
        <Campo id={id("condicion")} etiqueta={E.condicion} error={error("soloSi")}>
          <select id={id("condicion")} value={fila.cuando} onChange={(e) => cambiar({ cuando: e.target.value as "PRECIO" | "TEXTO" })} {...describir(id("condicion"), false, error("soloSi"))}>
            <option value="PRECIO">El precio de su orden</option>
            <option value="TEXTO">Otra condición (texto)</option>
          </select>
        </Campo>
        {fila.cuando === "PRECIO" ? (
          <CamposDePrecio {...campos} />
        ) : (
          <Campo id={id("texto")} etiqueta={E.texto} error={error("soloSi.texto")}>
            <textarea id={id("texto")} rows={2} maxLength={1900} value={fila.texto} onChange={(e) => cambiar({ texto: e.target.value })} {...describir(id("texto"), false, error("soloSi.texto"))} />
          </Campo>
        )}
      </div>
      {fila.cuando === "PRECIO" ? <p className="nota">{T.LA_MITAD}</p> : <p className="nota aviso">{T.TEXTO_SIN_EFECTO(fila.texto)}</p>}
    </fieldset>
  );
}
