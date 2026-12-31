import type { Ref } from "react";
import { citar, NOMBRE_DICE, respuestaDeLas } from "./textos";
import type { Vista } from "./vista";
import estilos from "./ahora.module.css";

interface PropsLoQueDice {
  readonly vista: Vista;
  readonly ref?: Ref<HTMLDivElement>;
}

/** Lo que dice el agente, a la vista. Recibe el foco al elegir; los cambios los anuncia la región de estado. */
export function LoQueDice({ vista, ref }: PropsLoQueDice) {
  return (
    <div
      ref={ref}
      className={estilos.dice}
      role="group"
      aria-label={NOMBRE_DICE}
      data-compacto={vista.compacto || undefined}
      data-dice
      tabIndex={-1}
    >
      {vista.etiquetaNivel && <p className={estilos.nivel}>{vista.etiquetaNivel}</p>}
      <p key={vista.claveFrase} className={estilos.frase}>
        {vista.frase}
      </p>
      {vista.detalles.length > 0 && (
        <ul className={estilos.detalles} role="list">
          {vista.detalles.map(({ texto, motivo }) => (
            <li key={texto} data-motivo={motivo || undefined}>
              {texto}
            </li>
          ))}
        </ul>
      )}
      {vista.respuesta && (
        <div key={vista.respuesta.id} className={estilos.respuesta} data-respuesta="">
          <p className={estilos.pregunta}>{citar(vista.respuesta.pregunta.texto)}</p>
          <p className={estilos.contestado}>{vista.respuesta.texto}</p>
          <p className={estilos.pregunta}>{respuestaDeLas(vista.respuesta.calculada.etiqueta)}</p>
        </div>
      )}
      {vista.aviso && <p className={estilos.aviso}>{vista.aviso}</p>}
      {vista.pregunta && <p className={estilos.pregunta}>{vista.pregunta}</p>}
    </div>
  );
}
