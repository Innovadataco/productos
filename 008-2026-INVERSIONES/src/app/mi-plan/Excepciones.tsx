"use client";
/** Las excepciones al mínimo: una lista de textos que se agregan y se quitan. */
import { Campo } from "../edicion/campos";
import { TEXTOS_MI_PLAN as T } from "./textos";

export interface Excepcion {
  readonly clave: number;
  readonly texto: string;
}

interface Props {
  readonly excepciones: readonly Excepcion[];
  readonly error: string | undefined;
  readonly editar: (clave: number, texto: string) => void;
  readonly quitar: (clave: number) => void;
  readonly agregar: () => void;
}

export function Excepciones({ excepciones, error, editar, quitar, agregar }: Props) {
  return (
    <fieldset className="mi-plan-solo-si">
      <legend>{T.EXCEPCIONES}</legend>
      {excepciones.map((e, i) => (
        <div className="mi-plan-excepcion" key={e.clave}>
          <Campo id={`mp-excepcion-${e.clave}`} etiqueta={`Excepción ${i + 1}`}>
            <input id={`mp-excepcion-${e.clave}`} type="text" autoComplete="off" maxLength={1900} value={e.texto} onChange={(ev) => editar(e.clave, ev.target.value)} />
          </Campo>
          <button type="button" className="edicion-quitar" onClick={() => quitar(e.clave)}>{`Quitar la excepción ${i + 1}`}</button>
        </div>
      ))}
      {error ? <p className="edicion-error">{error}</p> : null}
      <button type="button" className="edicion-agregar" onClick={agregar}>{T.AGREGAR_EXCEPCION}</button>
    </fieldset>
  );
}
