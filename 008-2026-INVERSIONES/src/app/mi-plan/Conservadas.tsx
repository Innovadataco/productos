/**
 * Las reglas que una fila no lee, con su texto (no solo un contador): se conservan tal cual al guardar, salvo las que
 * chocarían con un «No» o un «solo si» del mismo lado (ver src/plan/mi-plan/conflictos.ts).
 */
import { TEXTOS_MI_PLAN as T } from "./textos";
import type { ConservadaMiPlan } from "./tipos";

export function Conservadas({ reglas }: { readonly reglas: readonly ConservadaMiPlan[] }) {
  if (reglas.length === 0) return null;
  return (
    <div className="nota mi-plan-conservadas">
      <p>{T.CONSERVADAS(reglas.length)}</p>
      <ul>
        {reglas.map((r, i) => <li key={`${i}-${r.texto}`}>{r.texto}</li>)}
      </ul>
      {reglas.some((r) => r.choca) ? <p>{T.CONSERVADAS_CHOCAN}</p> : null}
    </div>
  );
}
