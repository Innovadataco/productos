/**
 * El rótulo del salto de precio y, si algún precio cae en un borde, su aviso: UN solo bloque para toda la pantalla de /operar. Quien
 * arma la pantalla (ResultadoPractico) decide dónde va: dentro del detalle de la decisión (el dueño) y, si no hay decisión, junto a la tabla de sensibilidad (la familia);
 * nunca en los dos sitios. Todo es texto (React escapa).
 */
import { AVISO_TICK_EN_BORDE, ETIQUETA_TICK } from "./texto-tick";

export function AvisoTick({ rotulo, enBorde }: { readonly rotulo: string; readonly enBorde: boolean }) {
  return (
    <div data-tick="" className="op-tick">
      <p><strong>{ETIQUETA_TICK}:</strong> {rotulo}</p>
      {enBorde ? <p data-tick-borde="" className="nota">{AVISO_TICK_EN_BORDE}</p> : null}
    </div>
  );
}
