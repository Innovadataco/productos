import type { OpcionAgente } from "../contrato/ahora";
import estilos from "./ahora.module.css";

interface PropsOpciones {
  readonly opciones: readonly OpcionAgente[];
  readonly ocupado: boolean;
  readonly onElegir: (opcion: OpcionAgente) => void;
}

export function Opciones({ opciones, ocupado, onElegir }: PropsOpciones) {
  if (opciones.length === 0) return null;
  return (
    <ul className={estilos.opciones} role="list">
      {opciones.map((opcion) => (
        <li key={opcion.id}>
          <button
            type="button"
            className={estilos.opcion}
            aria-disabled={ocupado || undefined}
            onClick={() => onElegir(opcion)}
          >
            {opcion.texto}
          </button>
        </li>
      ))}
    </ul>
  );
}
