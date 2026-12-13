"use client";
/**
 * «Guardar todo el plan»: UNA versión nueva con todas las filas y los generales, tal como están en pantalla. El botón NO envía:
 * valida (lo «por definir» y el plan vacío se dicen ANTES) y abre la confirmación; el único envío está en `guardar`, el
 * onSubmit, que solo se dispara con el botón «Guardar el plan completo» del diálogo. Escribir, elegir o pulsar el botón no llama a la ruta.
 */
import { useRef, useState, type FormEvent } from "react";
import { useHidratado, type Envio } from "../edicion/campos";
import { irA } from "../edicion/enviar";
import type { CampoConError } from "../edicion/tipos";
import { MENSAJES } from "../edicion/textos";
import { DialogoConfirmar } from "./DialogoConfirmar";
import { ResumenTodo } from "./ResumenTodo";
import { TEXTOS_MI_PLAN as T } from "./textos";
import type { EspecieMiPlan, FilaFormulario } from "./tipos";

interface Props {
  readonly envio: Envio;
  readonly bloqueada: boolean;
  readonly especies: readonly EspecieMiPlan[];
  readonly filas: Readonly<Record<string, FilaFormulario>>;
  /** Lo que impide guardar ahora (por definir, plan vacío); vacío = se puede pedir la confirmación. */
  readonly problemas: () => CampoConError[];
  readonly cuerpo: () => unknown;
  /** Las líneas de la confirmación (los «Se quita» y debajo los «Empieza a frenar»); las mismas funciones puras que usa el servidor. */
  readonly lineas: () => string[];
}

export function GuardarTodo({ envio, bloqueada, especies, filas, problemas, cuerpo, lineas }: Props) {
  const [confirmando, setConfirmando] = useState(false);
  const [quita, setQuita] = useState<readonly string[]>([]);
  const abre = useRef<HTMLButtonElement>(null);
  const hidratado = useHidratado();

  function pedir() {
    if (bloqueada || envio.enviando) return;
    const faltan = problemas();
    if (faltan.length > 0) return envio.fallar(faltan);
    envio.limpiar();
    setQuita(lineas());
    setConfirmando(true);
  }

  async function guardar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (bloqueada || !confirmando) return;
    setConfirmando(false);
    await envio.enviar<{ version?: unknown }>(cuerpo(), (r) => {
      if (typeof r.version !== "number" || !Number.isInteger(r.version)) return false;
      irA(`/mi-plan?guardada=${r.version}`);
      return true;
    });
  }

  return (
    <form className="edicion-form mi-plan-todo" noValidate onSubmit={guardar} aria-labelledby="mp-todo">
      <h2 id="mp-todo">{T.TODO_TITULO}</h2>
      <p>{T.TODO_INTRO}</p>
      {bloqueada ? <p className="nota aviso">{MENSAJES["PLAN_PROGRAMADO"]}</p> : null}
      <ResumenTodo envio={envio} especies={especies} filas={filas} />
      <div className="edicion-enviar">
        <button type="button" className="edicion-boton" ref={abre} onClick={pedir} disabled={!hidratado || bloqueada} aria-disabled={envio.enviando} aria-busy={envio.enviando}>{T.TODO_BOTON}</button>
        <p className="edicion-estado" role="status">{envio.enviando ? T.GUARDANDO : ""}</p>
      </div>
      {confirmando ? (
        <DialogoConfirmar titulo={T.TODO_TITULO} texto={T.TODO_CONFIRMA} detalle={T.TODO_DETALLE(especies.length)} lineas={quita} volverA={abre} cancelar={T.TODO_NO} alCancelar={() => setConfirmando(false)}>
          <button type="submit" className="edicion-boton">{T.TODO_SI}</button>
        </DialogoConfirmar>
      ) : null}
    </form>
  );
}
