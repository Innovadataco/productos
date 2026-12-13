/** La confirmación de «Guardar esta especie» cuando guardar quita reglas: una línea por cada «Se quita: …» y por cada «Empieza a frenar: …». Sin `lineas`, nada. */
import type { RefObject } from "react";
import { DialogoConfirmar } from "./DialogoConfirmar";
import { TEXTOS_MI_PLAN as T } from "./textos";

interface Props {
  readonly lineas: readonly string[] | null;
  readonly abre: RefObject<HTMLButtonElement | null>;
  readonly cancelar: () => void;
}

export function DialogoEspecie({ lineas, abre, cancelar }: Props) {
  if (lineas === null) return null;
  return (
    <DialogoConfirmar titulo={T.ESPECIE_TITULO} texto={T.ESPECIE_CONFIRMA} detalle={T.ESPECIE_DETALLE} lineas={lineas} volverA={abre} cancelar={T.TODO_NO} alCancelar={cancelar}>
      <button type="submit" className="edicion-boton">{T.ESPECIE_SI}</button>
    </DialogoConfirmar>
  );
}
