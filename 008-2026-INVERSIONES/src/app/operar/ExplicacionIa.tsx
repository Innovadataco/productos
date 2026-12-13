/**
 * La explicación de la IA de una simulación, ya validada por el servidor (`validarSalida`): un h4 «Explicación con IA», hasta
 * 4 párrafos que describen cómo queda el portafolio después de la operación, el encabezado «Para revisar:» que pone el
 * código con hasta 2 ítems en un <ol>, y el aviso fijo. Todo es TEXTO (React escapa: nada de HTML) y sin región viva: lo
 * que se anuncia es solo el estado del pedido (BotonExplicar).
 */
import { useId } from "react";
import { TEXTOS_EXPLICAR as T } from "./textos-simulador";

export const MAX_FRASES_EXPLICACION = 4;
export const MAX_ITEMS_EXPLICACION = 2;

export interface DatosExplicacion {
  readonly frases: readonly string[];
  readonly revisar: readonly string[];
  readonly aviso: string;
}

export function ExplicacionIa({ frases, revisar, aviso }: DatosExplicacion) {
  const encabezado = useId();
  const items = revisar.slice(0, MAX_ITEMS_EXPLICACION);
  return (
    <div className="op-explicacion">
      <h4>{T.TITULO}</h4>
      {frases.slice(0, MAX_FRASES_EXPLICACION).map((f, i) => <p key={`${i}-${f}`} className="op-explicacion-frase">{f}</p>)}
      {items.length === 0 ? null : (
        <>
          <p id={encabezado} className="op-explicacion-revisar">{T.REVISAR}</p>
          <ol className="op-explicacion-lista" aria-labelledby={encabezado}>
            {items.map((x, i) => <li key={`${i}-${x}`}>{x}</li>)}
          </ol>
        </>
      )}
      <p className="nota op-explicacion-aviso">{aviso}</p>
    </div>
  );
}
