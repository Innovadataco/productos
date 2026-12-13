"use client";
/** El resumen de errores de «Guardar todo»: cada error nombra su especie (la fila es un índice del pedido) y enlaza a su campo. */
import type { MouseEvent } from "react";
import type { Envio } from "../edicion/campos";
import { TEXTOS_PLAN, mensajeDeCampo } from "../edicion/textos";
import type { CampoConError } from "../edicion/tipos";
import { idDeCampo } from "./formulario";
import type { EspecieMiPlan, FilaFormulario } from "./tipos";

interface Props {
  readonly envio: Envio;
  readonly especies: readonly EspecieMiPlan[];
  readonly filas: Readonly<Record<string, FilaFormulario>>;
}

const DE_FILA = /^filas\[(\d+)\](?:\.(.+))?$/;

function describirError(c: CampoConError, { especies, filas }: Pick<Props, "especies" | "filas">): { readonly texto: string; readonly id: string | undefined } {
  const m = DE_FILA.exec(c.campo);
  const especie = m ? especies[Number(m[1])] : undefined;
  if (!m || !especie) return { texto: mensajeDeCampo(c), id: c.campo === "generales.minimo" ? "mp-minimo" : undefined };
  const resto = m[2] ?? "";
  return { texto: `${especie.nemotecnico} · ${mensajeDeCampo({ campo: resto, codigo: c.codigo })}`, id: idDeCampo(especie.id, resto, filas[especie.id]?.cantidadModo ?? "TODAS") };
}

function irAlCampo(evento: MouseEvent<HTMLAnchorElement>, id: string): void {
  const control = document.getElementById(id);
  if (!control) return;
  evento.preventDefault();
  control.focus();
}

export function ResumenTodo({ envio, especies, filas }: Props) {
  const e = envio.estado;
  return (
    <div className="edicion-resumen" tabIndex={-1} ref={envio.resumen} aria-labelledby="mp-todo-resumen">
      {e.tipo === "error" ? (
        <>
          <p className="edicion-resumen-titulo" id="mp-todo-resumen">{e.campos.length > 0 ? TEXTOS_PLAN.RESUMEN : e.mensaje}</p>
          <ul>
            {e.campos.map((c, i) => {
              const { texto, id } = describirError(c, { especies, filas });
              return <li key={`${c.campo}-${c.codigo}-${i}`}>{id ? <a href={`#${id}`} onClick={(ev) => irAlCampo(ev, id)}>{texto}</a> : texto}</li>;
            })}
          </ul>
        </>
      ) : null}
    </div>
  );
}
