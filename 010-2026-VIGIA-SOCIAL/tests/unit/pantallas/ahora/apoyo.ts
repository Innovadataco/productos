/** Pinta la pantalla a HTML en node, con funciones que no hacen nada. */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PantallaAhora } from "@/pantallas/ahora/PantallaAhora";
import type { EstadoAhora } from "@/pantallas/contrato/ahora";

const nada = () => undefined;

export function pintar(estado: EstadoAhora): string {
  return renderToStaticMarkup(
    createElement(PantallaAhora, { estado, onPreguntar: nada, onReintentar: nada, onCambiarParte: nada }),
  );
}
