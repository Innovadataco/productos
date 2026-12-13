"use client";
/** Los dos selectores de la fila: Comprar (Sí, No o por definir) y Vender (además, «Solo si…»). */
import { Campo, describir } from "../edicion/campos";
import { TEXTOS_MI_PLAN as T } from "./textos";
import type { CamposFila } from "./tipos";

const E = T.ETIQUETAS;

export function ComprarVender({ id, fila, cambiar, error }: CamposFila) {
  return (
    <div className="edicion-rejilla">
      <Campo id={id("comprar")} etiqueta={E.comprar} error={error("comprar")}>
        <select id={id("comprar")} value={fila.comprar ?? ""} onChange={(e) => cambiar({ comprar: e.target.value === "" ? null : (e.target.value as "SI" | "NO") })} {...describir(id("comprar"), false, error("comprar"))}>
          <option value="SI">Sí</option>
          <option value="NO">No</option>
          <option value="">{T.POR_DEFINIR}</option>
        </select>
      </Campo>
      <Campo id={id("vender")} etiqueta={E.vender} error={error("vender")}>
        <select id={id("vender")} value={fila.vender ?? ""} onChange={(e) => cambiar({ vender: e.target.value === "" ? null : (e.target.value as "SI" | "NO" | "SOLO_SI") })} {...describir(id("vender"), false, error("vender"))}>
          <option value="SI">Sí</option>
          <option value="NO">No</option>
          <option value="SOLO_SI">Solo si…</option>
          <option value="">{T.POR_DEFINIR}</option>
        </select>
      </Campo>
    </div>
  );
}
