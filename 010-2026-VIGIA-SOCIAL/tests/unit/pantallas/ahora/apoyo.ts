/** Pinta la pantalla a HTML en node, con funciones que no hacen nada. */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PantallaAhora } from "@/pantallas/ahora/PantallaAhora";
import type { EstadoAhora } from "@/pantallas/contrato/ahora";

const nada = () => undefined;

/** `campoLibre`: con el campo para escribir, que por omisión no se ve. */
export function pintar(estado: EstadoAhora, campoLibre = false): string {
  return renderToStaticMarkup(
    createElement(PantallaAhora, { estado, campoLibre, onPreguntar: nada, onReintentar: nada, onCambiarParte: nada }),
  );
}
