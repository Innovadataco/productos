import type { Ref } from "react";
import type { Vista } from "./vista";
import estilos from "./ahora.module.css";

interface PropsLoQueDice {
  readonly vista: Vista;
  readonly ref?: Ref<HTMLDivElement>;
}

/** Lo que dice el agente. Región viva: el lector de pantalla anuncia cada cambio. Recibe el foco al elegir. */
export function LoQueDice({ vista, ref }: PropsLoQueDice) {
  return (
    <div ref={ref} className={estilos.dice} tabIndex={-1} aria-live="polite">
      {vista.etiquetaNivel && <p className={estilos.nivel}>{vista.etiquetaNivel}</p>}
      <p key={vista.claveFrase} className={estilos.frase}>
        {vista.frase}
      </p>
      {vista.aviso && <p className={estilos.aviso}>{vista.aviso}</p>}
      {vista.pregunta && <p className={estilos.pregunta}>{vista.pregunta}</p>}
    </div>
  );
}
