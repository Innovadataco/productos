/**
 * La gráfica de barras de la proyección: SVG en línea, sin JavaScript de cliente. Relleno LISO = decretado; RAYADO (un <pattern>) = supuesto: el
 * rayado distingue sin depender del color (accesibilidad). Si no hay pagos, una nota y ninguna gráfica. La geometría ya viene calculada
 * (src/dividendos/barras.ts); cada horizonte lleva su propio id de patrón.
 */
import { LEYENDA_LLENO, LEYENDA_RAYADO, PROYECCION_VACIA } from "./textos-dividendos";
import type { ProyeccionVista } from "./tipos";

const ANCHO_LIENZO_BASE = 360;
const MARGEN = 10;
const RAYAS = 8;
/** La letra más chica del lienzo es de 12 unidades: con 11/12 del ancho del lienzo como mínimo (en toda gráfica, ancha o no), nunca baja de 11 px; si el contenedor es más angosto, la caja se desplaza con el teclado. */
const PX_MINIMOS_POR_UNIDAD = 11 / 12;

export function ProyeccionBarras({ proyeccion: p }: { readonly proyeccion: ProyeccionVista }) {
  if (p.vacia) return <p className="nota">{PROYECCION_VACIA}</p>;
  const patron = `rayas-${p.clave}`;
  return (
    <>
      <div className="grafica" data-testid="grafica" role="region" aria-label={`Gráfica de ${p.periodo}`} tabIndex={0}>
        <svg viewBox={`0 0 ${p.ancho} ${p.alto}`} role="img" aria-label={p.aria} style={{ minWidth: `${Math.ceil(p.ancho * PX_MINIMOS_POR_UNIDAD)}px` }}>
          <defs>
            <pattern id={patron} data-testid="rayas" patternUnits="userSpaceOnUse" width={RAYAS} height={RAYAS} patternTransform="rotate(45)">
              <rect width={RAYAS} height={RAYAS} fill="var(--panel)" />
              <line x1={0} y1={0} x2={0} y2={RAYAS} stroke="var(--muted)" strokeWidth={3} />
            </pattern>
          </defs>
          <line x1={MARGEN} y1={p.baseY} x2={p.ancho - MARGEN} y2={p.baseY} stroke="var(--line)" strokeWidth={1.5} />
          {p.barras.map((b) => (
            <g key={b.geometria.mes}>
              {b.geometria.segmentos.map((s) => (
                <rect key={s.serie} x={b.geometria.x} y={s.y} width={b.geometria.ancho} height={s.alto} rx={3} fill={s.serie === "lleno" ? "var(--gain)" : `url(#${patron})`} {...(s.serie === "rayado" ? { stroke: "var(--muted)", strokeWidth: 1 } : {})} />
              ))}
              <text x={b.geometria.centro} y={b.geometria.yTotal} textAnchor="middle" fontSize={12} fontFamily="var(--mono)" fill="var(--fg)">{b.totalTexto}</text>
              <text x={b.geometria.centro} y={p.baseY + 18} textAnchor="middle" fontSize={13} fill="var(--muted)">{p.ancho > ANCHO_LIENZO_BASE ? b.geometria.etiquetaCorta : b.geometria.etiqueta}</text>
            </g>
          ))}
        </svg>
      </div>
      <p className="leyenda" data-testid="leyenda">
        <span className="sw lleno" aria-hidden="true" /> {LEYENDA_LLENO} &nbsp; <span className="sw rayado" aria-hidden="true" /> {LEYENDA_RAYADO}
      </p>
    </>
  );
}
