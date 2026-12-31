import { Component, createRef } from "react";
import type { OpcionAgente } from "../contrato/ahora";
import estilos from "./ahora.module.css";

interface PropsOpciones {
  readonly opciones: readonly OpcionAgente[];
  readonly ocupado: boolean;
  readonly onElegir: (opcion: OpcionAgente) => void;
  /** La opción que tenía el foco ya no está. */
  readonly onFocoPerdido: () => void;
}

/**
 * Es una clase porque solo así se puede mirar, justo antes de cambiar el documento, qué opción tenía el foco.
 */
export class Opciones extends Component<PropsOpciones> {
  private readonly lista = createRef<HTMLUListElement>();

  override getSnapshotBeforeUpdate(): Element | null {
    const enfocado = this.lista.current?.ownerDocument.activeElement ?? null;
    return this.lista.current?.contains(enfocado) ? enfocado : null;
  }

  override componentDidUpdate(_antes: PropsOpciones, _estado: unknown, enfocado: Element | null): void {
    if (enfocado && !enfocado.isConnected) this.props.onFocoPerdido();
  }

  override render() {
    const { opciones, ocupado, onElegir } = this.props;
    if (opciones.length === 0) return null;
    return (
      <ul ref={this.lista} className={estilos.opciones} role="list">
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
}
