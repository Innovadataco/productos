/**
 * Una especie de solo lectura: su fila no representa fielmente sus reglas (2 o más prohibiciones, 2 o más condicionales del mismo
 * lado, plazos que no cuadran). Se ven tal cual, con su texto, y se editan en el editor técnico del plan. No tiene «Guardar esta
 * especie»; «Guardar todo el plan» la deja intacta.
 */
import { TEXTOS_MI_PLAN as T } from "./textos";
import type { EspecieMiPlan } from "./tipos";

export function EspecieSoloLectura({ especie }: { readonly especie: EspecieMiPlan }) {
  const id = `mp-${especie.id}-titulo`;
  return (
    <section className="edicion-form mi-plan-especie mi-plan-solo-lectura" aria-labelledby={id}>
      <h3 id={id}>{especie.nemotecnico}</h3>
      <p className="nota aviso">{T.SOLO_TECNICO}</p>
      <ul>
        {especie.reglasTexto.map((t, i) => <li key={`${i}-${t}`}>{t}</li>)}
      </ul>
      <p className="nota"><a href="/edicion/plan">{T.EDITOR_TECNICO}</a></p>
    </section>
  );
}
