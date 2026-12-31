import type { Ref } from "react";
import { NOMBRE_DICE } from "./textos";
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
      data-con-aviso={vista.aviso ? true : undefined}
      data-dice
      tabIndex={-1}
    >
      {vista.etiquetaNivel && <p className={estilos.nivel}>{vista.etiquetaNivel}</p>}
      <p key={vista.claveFrase} className={estilos.frase}>
        {vista.frase}
      </p>
      {vista.aviso && <p className={estilos.aviso}>{vista.aviso}</p>}
      {vista.pregunta && <p className={estilos.pregunta}>{vista.pregunta}</p>}
    </div>
  );
}
