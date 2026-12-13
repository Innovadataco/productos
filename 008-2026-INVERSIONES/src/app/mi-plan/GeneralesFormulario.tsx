"use client";
/**
 * Las reglas generales del portafolio: el mínimo por orden, sus excepciones y «sin tope de peso». NADA se envía hasta el clic
 * en «Guardar las reglas generales» (el único envío está en `guardar`, el onSubmit); Enter en un campo no envía. Con una
 * versión programada, deshabilitado. En «Guardar todo» el estado lo lleva el plan completo (`control`).
 */
import { type FormEvent } from "react";
import { Campo, ResumenErrores, describir, useEnvio } from "../edicion/campos";
import { irA } from "../edicion/enviar";
import { MENSAJES } from "../edicion/textos";
import { BotonGuardar } from "./BotonGuardar";
import { Conservadas } from "./Conservadas";
import { Excepciones } from "./Excepciones";
import { bloquearEnter, cuerpoDeGenerales } from "./formulario";
import { sinGenerales, useGenerales, type ControlGenerales } from "./generales-estado";
import { TEXTOS_MI_PLAN as T } from "./textos";
import type { GeneralesFormulario as Generales, OrigenFila } from "./tipos";

interface Props {
  readonly versionBase: number;
  readonly bloqueada: boolean;
  readonly generales: Generales;
  readonly origen: OrigenFila;
  readonly conservadas: readonly string[];
  /** B1: lo que decía la regla del mínimo, si no es el texto del sistema. */
  readonly textoMinimo: string | null;
  /** Reglas del plan que no son del portafolio: sin ellas, guardar generales vacíos dejaría el plan sin reglas. */
  readonly otrasReglas: number;
  /** «Guardar todo»: el estado y los errores los lleva el plan completo. */
  readonly control?: { readonly estado: ControlGenerales; readonly errorTodo: (campo: string) => string | undefined };
}

export function GeneralesFormulario({ versionBase, bloqueada, generales, origen, conservadas, textoMinimo, otrasReglas, control }: Props) {
  const propio = useGenerales(generales);
  const g = control?.estado ?? propio;
  const envio = useEnvio("/api/plan/mi-plan");
  const error = (campo: string) => envio.errorDe(campo) ?? control?.errorTodo(campo);
  const planVacio = sinGenerales(g) && otrasReglas === 0 && conservadas.length === 0;

  async function guardar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (bloqueada) return;
    if (planVacio) return envio.fallar([{ campo: "generales", codigo: "PLAN_SIN_NINGUNA" }]);
    await envio.enviar<{ version?: unknown }>(cuerpoDeGenerales(versionBase, g.minimo, g.excepciones.map((e) => e.texto), g.sinTope), (r) => {
      if (typeof r.version !== "number" || !Number.isInteger(r.version)) return false;
      irA(`/mi-plan?guardada=${r.version}`);
      return true;
    });
  }

  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- B3: solo frena el envío implícito con Enter; el teclado no activa nada más
    <form className="edicion-form mi-plan-generales" noValidate onSubmit={guardar} onKeyDown={bloquearEnter} aria-label={T.GENERALES}>
      {origen === "PROPUESTA" ? <p className="nota aviso">{T.PROPUESTA_GENERALES}</p> : null}
      {textoMinimo !== null ? <p className="nota aviso">{T.TEXTO_PROPIO_MINIMO(textoMinimo)}</p> : null}
      <Conservadas reglas={conservadas.map((texto) => ({ texto, choca: false }))} />
      {planVacio ? <p className="nota aviso" role="status">{MENSAJES["PLAN_SIN_NINGUNA"]}</p> : null}
      {bloqueada ? <p className="nota aviso">{MENSAJES["PLAN_PROGRAMADO"]}</p> : null}
      <ResumenErrores envio={envio} idDe={(campo) => (campo === "generales.minimo" ? "mp-minimo" : undefined)} />
      <Campo id="mp-minimo" etiqueta={T.ETIQUETAS.minimo} ayuda={`${T.AYUDA_MINIMO} ${T.AYUDA_NIVEL}`} error={error("generales.minimo")}>
        <input id="mp-minimo" type="text" inputMode="decimal" autoComplete="off" maxLength={64} value={g.minimo} onChange={(e) => g.setMinimo(e.target.value)} {...describir("mp-minimo", true, error("generales.minimo"))} />
      </Campo>
      <Excepciones excepciones={g.excepciones} error={error("generales.excepciones")} editar={g.editar} quitar={(c) => { envio.limpiar(); g.quitar(c); }} agregar={() => { envio.limpiar(); g.agregar(); }} />
      <div className="edicion-campo edicion-casilla">
        <input id="mp-sin-tope" type="checkbox" checked={g.sinTope} onChange={(e) => g.setSinTope(e.target.checked)} />
        <label htmlFor="mp-sin-tope">{T.ETIQUETAS.sinTope}</label>
      </div>
      <BotonGuardar texto={T.GUARDAR_GENERALES} bloqueada={bloqueada} enviando={envio.enviando} />
    </form>
  );
}
