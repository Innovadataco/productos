/**
 * Un dial de la rentabilidad por dividendo: un medio círculo de SVG en línea (sin JavaScript de cliente), con su texto accesible. Es un dato
 * INFORMATIVO: sin umbral y sin color de riesgo (el arco usa el color de «ganancia» del tema y el fondo, el de las líneas). El valor que se escribe es
 * el real, aunque pase la escala y el arco se llene. La geometría ya viene calculada (src/dividendos/dial.ts).
 */
import { numero } from "../tablero/formato";
import { DIAL_CHIP } from "./textos-dividendos";
import type { DialVista } from "./tipos";

const ANCHO_TRAZO = 14;

export function Dial({ dial }: { readonly dial: DialVista }) {
  const g = dial.geometria;
  const escala = numero(g.escalaPct, Number.isInteger(g.escalaPct) ? 0 : 1);
  return (
    <div className="dial tarjeta" data-testid="dial">
      <svg viewBox="0 0 200 124" role="img" aria-label={dial.aria}>
        <path d={g.fondo} fill="none" stroke="var(--line)" strokeWidth={ANCHO_TRAZO} strokeLinecap="round" />
        {g.relleno === null ? null : <path d={g.relleno} fill="none" stroke="var(--gain)" strokeWidth={ANCHO_TRAZO} strokeLinecap="round" />}
        {g.marca === null ? null : <line x1={g.marca.x1} y1={g.marca.y1} x2={g.marca.x2} y2={g.marca.y2} stroke="var(--fg)" strokeWidth={3} />}
        <text x={100} y={86} textAnchor="middle" fontSize={32} fontFamily="var(--mono)" fill="var(--fg)">{dial.valor}</text>
        <text x={100} y={104} textAnchor="middle" fontSize={14} fill="var(--muted)">%</text>
        <text x={20} y={121} textAnchor="middle" fontSize={14} fill="var(--muted)">0</text>
        <text x={180} y={121} textAnchor="middle" fontSize={14} fill="var(--muted)">{`${escala} %`}</text>
      </svg>
      <p className="eyebrow">{dial.titulo}</p>
      <span className="chip">{DIAL_CHIP}</span>
    </div>
  );
}
