"use client";
/**
 * El «?» plegado de cada campo del simulador: un botón con `aria-expanded` y `aria-controls` que muestra la ayuda larga del campo (la corta queda siempre
 * a la vista). El estado (qué «?» está abierto) lo lleva el formulario, que suma el id del texto al `aria-describedby` del campo solo mientras está abierto.
 */
import type { ReactNode } from "react";

/** El id del texto plegado de un campo. */
export const idMas = (campo: string): string => `sim-mas-${campo}`;

export function BotonMas({ campo, etiqueta, abierta, alAlternar }: { readonly campo: string; readonly etiqueta: string; readonly abierta: boolean; readonly alAlternar: (campo: string) => void }) {
  return (
    <button type="button" className="op-sim-mas-boton" data-mas-boton={campo} aria-expanded={abierta} aria-controls={idMas(campo)} onClick={() => alAlternar(campo)}>
      <span aria-hidden="true">?</span>
      <span className="sr">{`Más ayuda: ${etiqueta}`}</span>
    </button>
  );
}

export function TextoMas({ campo, abierta, children }: { readonly campo: string; readonly abierta: boolean; readonly children: ReactNode }) {
  return <p className="nota op-sim-ayuda op-sim-mas-texto" id={idMas(campo)} hidden={!abierta}>{children}</p>;
}
