"use client";
/** El botón de envío de un formulario de «Mi plan»: deshabilitado hasta hidratar y con una versión programada; avisa «Guardando…». */
import type { Ref } from "react";
import { useHidratado } from "../edicion/campos";
import { TEXTOS_MI_PLAN as T } from "./textos";

export function BotonGuardar({ texto, bloqueada, enviando, refBoton }: { readonly texto: string; readonly bloqueada: boolean; readonly enviando: boolean; readonly refBoton?: Ref<HTMLButtonElement> }) {
  const hidratado = useHidratado();
  return (
    <div className="edicion-enviar">
      <button type="submit" className="edicion-boton" ref={refBoton} disabled={!hidratado || bloqueada} aria-disabled={enviando} aria-busy={enviando}>{texto}</button>
      <p className="edicion-estado" role="status">{enviando ? T.GUARDANDO : ""}</p>
    </div>
  );
}
