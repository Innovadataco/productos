/**
 * La opinión de la IA en la zona de decisión: SOLO si hay opinión, un plegado nativo CERRADO («Opinión de la IA») con su texto, al final de la zona. Sin opinión
 * no se pinta nada (ni plegada ni con un texto vacío): hoy ninguna parte del sistema produce una opinión, y a la vista solo quedan las líneas de cifras.
 * El texto llega ya armado (React escapa); esta pieza no lo inventa. Hoy nadie le pasa `opinion` (Decision.tsx no la recibe de ninguna parte): la activará el armador
 * de la opinión de la IA (R-IA3, hoy parado); sin opinión no se pinta nada.
 */
import { TEXTOS as T } from "./textos";

export function OpinionIa({ opinion }: { readonly opinion?: string | null }) {
  if (opinion === undefined || opinion === null || opinion.trim() === "") return null;
  return (
    <details data-opinion-ia="" data-plegado="ia" className="op-decision-ia op-decision-plegado">
      <summary>{T.OPINION_IA}</summary>
      <p className="nota">{opinion}</p>
    </details>
  );
}
