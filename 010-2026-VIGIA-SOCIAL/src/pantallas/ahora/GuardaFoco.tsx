import { Component, createRef, type ReactNode, type RefObject } from "react";

interface PropsGuardaFoco {
  readonly className: string | undefined;
  /** A donde va el foco si el control que lo tenía desaparece. */
  readonly destino: RefObject<HTMLElement | null>;
  readonly children: ReactNode;
}

/** Es una clase porque solo así se puede mirar, justo antes de cambiar el documento, quién tenía el foco. */
export class GuardaFoco extends Component<PropsGuardaFoco> {
  private readonly raiz = createRef<HTMLDivElement>();

  override getSnapshotBeforeUpdate(): Element | null {
    const enfocado = this.raiz.current?.ownerDocument.activeElement ?? null;
    return this.raiz.current?.contains(enfocado) ? enfocado : null;
  }

  override componentDidUpdate(_antes: PropsGuardaFoco, _estado: unknown, enfocado: Element | null): void {
    if (enfocado && !enfocado.isConnected) this.props.destino.current?.focus();
  }

  override render() {
    return (
      <div ref={this.raiz} className={this.props.className}>
        {this.props.children}
      </div>
    );
  }
}
