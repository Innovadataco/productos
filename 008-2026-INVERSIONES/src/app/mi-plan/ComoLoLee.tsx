/** El plegado «Cómo lo lee el sistema»: los matices del motor según el sentido elegido (B2: «o por debajo» / «o por encima»). */
import { TEXTOS_MI_PLAN as T } from "./textos";
import type { FilaFormulario } from "./tipos";

export function ComoLoLee({ fila }: { readonly fila: FilaFormulario }) {
  const matices = T.MATICES[fila.sentido];
  return (
    <details className="mi-plan-explica">
      <summary>{T.COMO_LO_LEE}</summary>
      <ul>
        {matices.map((t) => <li key={t}>{t}</li>)}
      </ul>
      {fila.cuando === "TEXTO" && fila.vender === "SOLO_SI" ? <p>{T.TEXTO_EXPLICA}</p> : null}
    </details>
  );
}
