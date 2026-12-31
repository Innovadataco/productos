import estilos from "./ahora.module.css";
import { NOMBRE_BARRA, PARTE_AHORA } from "./textos";

export interface Parte {
  readonly id: string;
  readonly texto: string;
}

/** Cada entrega suma aquí la parte que ya sirve. */
export const PARTES: readonly Parte[] = [{ id: "ahora", texto: PARTE_AHORA }];

export interface PropsBarraDePartes {
  readonly partes: readonly Parte[];
  readonly actual: string;
  readonly onCambiar: (parteId: string) => void;
}

/** Con menos de dos partes no hay a dónde ir: no se pinta nada. */
export function BarraDePartes({ partes, actual, onCambiar }: PropsBarraDePartes) {
  if (partes.length < 2) return null;
  return (
    <nav className={estilos.barra} aria-label={NOMBRE_BARRA}>
      <ul className={estilos.partes} role="list">
        {partes.map((parte) => (
          <li key={parte.id}>
            {parte.id === actual ? (
              <span className={estilos.parteActual} aria-current="page">
                {parte.texto}
              </span>
            ) : (
              <button type="button" className={estilos.parte} onClick={() => onCambiar(parte.id)}>
                {parte.texto}
              </button>
            )}
          </li>
        ))}
      </ul>
    </nav>
  );
}
