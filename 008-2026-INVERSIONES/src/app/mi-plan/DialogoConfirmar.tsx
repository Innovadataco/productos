"use client";
/**
 * Un diálogo de confirmación accesible (la app no tenía uno; no se usa window.confirm): role="dialog", aria-modal, título y
 * descripción enlazados, el foco entra en «Cancelar» (la salida segura), Tab no sale del diálogo, Escape cierra y, al cerrar,
 * el foco vuelve al botón que lo abrió (por una referencia `volverA`, no por document.activeElement: WebKit no enfoca un botón
 * al pulsarlo). Mientras está abierto, el resto de la página queda `inert` (ni foco, ni clic, ni lectores). `lineas` son las
 * reglas que el guardado quita («Se quita: …»), una por línea. `children` es el botón de confirmar (el que envía el formulario
 * que lo contiene).
 */
import { useEffect, useId, useRef, type ReactNode, type RefObject } from "react";

interface Props {
  readonly titulo: string;
  readonly texto: string;
  readonly detalle: string;
  /** Lo que el guardado quita, una línea por regla; vacío = no se muestra la lista. */
  readonly lineas?: readonly string[];
  readonly cancelar: string;
  readonly alCancelar: () => void;
  /** El botón que abrió el diálogo: a él vuelve el foco al cerrar. */
  readonly volverA: RefObject<HTMLElement | null>;
  readonly children: ReactNode;
}

const FOCALIZABLES = "button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled])";

/** Marca `inert` a todo lo que no es el diálogo ni uno de sus ancestros (los hermanos de cada ancestro). Devuelve cómo deshacerlo. */
function inertizarElResto(dialogo: HTMLElement): () => void {
  const marcados: Element[] = [];
  for (let nodo: HTMLElement | null = dialogo; nodo && nodo !== document.documentElement; nodo = nodo.parentElement) {
    for (const hermano of nodo.parentElement?.children ?? []) {
      if (hermano === nodo || hermano.hasAttribute("inert") || hermano.tagName === "SCRIPT") continue;
      hermano.setAttribute("inert", "");
      marcados.push(hermano);
    }
  }
  return () => marcados.forEach((e) => e.removeAttribute("inert"));
}

export function DialogoConfirmar({ titulo, texto, detalle, lineas = [], cancelar, alCancelar, volverA, children }: Props) {
  const raiz = useRef<HTMLDivElement>(null);
  const alCerrar = useRef(alCancelar);
  const idTitulo = useId();
  const idTexto = useId();
  useEffect(() => {
    alCerrar.current = alCancelar;
  });
  useEffect(() => {
    const dialogo = raiz.current;
    const abridor = volverA.current; // el botón ya existe al abrir: es el mismo al cerrar
    const deshacer = dialogo ? inertizarElResto(dialogo) : () => undefined;
    dialogo?.querySelector<HTMLElement>("[data-cancelar]")?.focus();
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key === "Escape") return alCerrar.current();
      if (e.key !== "Tab") return;
      const dentro = [...(raiz.current?.querySelectorAll<HTMLElement>(FOCALIZABLES) ?? [])];
      const actual = dentro.indexOf(document.activeElement as HTMLElement);
      const siguiente = dentro.at(e.shiftKey ? actual - 1 : (actual + 1) % dentro.length);
      if (!siguiente) return;
      e.preventDefault();
      siguiente.focus();
    };
    document.addEventListener("keydown", alTeclear);
    return () => {
      document.removeEventListener("keydown", alTeclear);
      deshacer();
      abridor?.focus();
    };
  }, [volverA]);
  return (
    <div className="mi-plan-dialogo-fondo">
      <div className="mi-plan-dialogo" role="dialog" aria-modal="true" aria-labelledby={idTitulo} aria-describedby={idTexto} ref={raiz}>
        <h2 id={idTitulo}>{titulo}</h2>
        <div id={idTexto}>
          <p><strong>{texto}</strong></p>
          <p>{detalle}</p>
          {lineas.length > 0 ? <ul className="mi-plan-dialogo-quita">{lineas.map((l, i) => <li key={`${i}-${l}`}>{l}</li>)}</ul> : null}
        </div>
        <div className="mi-plan-dialogo-botones">
          <button type="button" className="edicion-agregar" data-cancelar="" onClick={alCancelar}>{cancelar}</button>
          {children}
        </div>
      </div>
    </div>
  );
}
