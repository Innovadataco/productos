/**
 * El selector «Qué quiere ver» del resultado del simulador: dos botones (`aria-pressed`) en un grupo con nombre. El activo se
 * distingue por algo más que el color (negrita y una marca «✓» que pone el CSS; el lector ya oye «pulsado»). Cambiar de modo
 * solo cambia el estado de la pantalla: no vuelve a pedir nada.
 */
import type { Modo } from "./modo-resultado";
import { TEXTOS_SIMULADOR as T } from "./textos-simulador";

const OPCIONES: readonly { readonly modo: Modo; readonly texto: string }[] = [
  { modo: "accion", texto: T.MODO_ACCION },
  { modo: "portafolio", texto: T.MODO_PORTAFOLIO },
];

export function SelectorModo({ modo, alElegir }: { readonly modo: Modo; readonly alElegir: (m: Modo) => void }) {
  return (
    <div className="op-sim-modo" role="group" aria-label={T.MODO_GRUPO}>
      {OPCIONES.map((o) => (
        <button key={o.modo} type="button" aria-pressed={modo === o.modo} onClick={() => alElegir(o.modo)}>{o.texto}</button>
      ))}
    </div>
  );
}
