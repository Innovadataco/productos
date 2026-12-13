"use client";
/**
 * Una especie de «Mi plan»: Comprar, Vender (con «solo si» si hace falta), hasta cuándo y una nota. NADA se envía hasta el
 * clic en «Guardar esta especie» (el único envío está en `guardar`, el onSubmit): escribir, elegir, enfocar o pulsar Enter
 * en un campo no llama a la ruta. Una fila «por definir» no se envía, ni la que dejaría el plan sin reglas. Con una versión
 * programada el botón queda deshabilitado. Si guardar quita una condicional o una prohibición que existía, antes pide la
 * confirmación con una línea «Se quita: …» por regla y otra «Empieza a frenar: …» por lado (las mismas funciones puras que usa el
 * servidor); si no quita ni empieza a frenar nada, no hay diálogo. Con 201 recarga /mi-plan.
 */
import { useRef, useState, type FormEvent } from "react";
import { MENSAJES } from "../edicion/textos";
import { Campo, ResumenErrores, describir, useEnvio } from "../edicion/campos";
import { irA } from "../edicion/enviar";
import { MAX_TEXTO } from "@/plan/validar";
import { AvisosEspecie } from "./AvisosEspecie";
import { BotonGuardar } from "./BotonGuardar";
import { ComoLoLee } from "./ComoLoLee";
import { ComprarVender } from "./ComprarVender";
import { DialogoEspecie } from "./DialogoEspecie";
import { HastaCampo } from "./HastaCampo";
import { SoloSiCampos } from "./SoloSiCampos";
import { bloquearEnter, cuerpoDeEspecie, faltantes, idDeCampo, lineasDeConfirmacion, resumenDeFila, sinReglasDeEspecie } from "./formulario";
import { TEXTOS_MI_PLAN as T } from "./textos";
import type { CamposFila, ControlFila, EspecieMiPlan, FilaFormulario } from "./tipos";

interface Props {
  readonly versionBase: number;
  /** El día de hoy (AAAA-MM-DD) con el que se leyó el plan: la pantalla calcula el «Se quita» con él. */
  readonly hoy: string;
  readonly bloqueada: boolean;
  readonly especie: EspecieMiPlan;
  /** «Guardar todo»: la fila la maneja el plan completo (su estado y sus errores). */
  readonly control?: ControlFila;
}

export function EspecieFormulario({ versionBase, hoy, bloqueada, especie, control }: Props) {
  const [propia, setPropia] = useState<FilaFormulario>(especie.fila);
  const fila = control?.fila ?? propia;
  const envio = useEnvio("/api/plan/mi-plan");
  const id = (campo: string) => `mp-${especie.id}-${campo}`;
  const error = (campo: string) => envio.errorDe(`filas[0].${campo}`) ?? control?.errorTodo(campo);
  const cambiar = control?.cambiar ?? ((cambio: Partial<FilaFormulario>) => setPropia((f) => ({ ...f, ...cambio })));
  const campos: CamposFila = { id, fila, error, cambiar };
  const idDe = (campo: string) => idDeCampo(especie.id, campo.replace(/^filas\[0\]\./, ""), fila.cantidadModo);

  const [quita, setQuita] = useState<readonly string[] | null>(null); // lo que guardar quitaría o empezaría a frenar, mientras se pide la confirmación
  const abre = useRef<HTMLButtonElement>(null);
  async function guardar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (bloqueada || envio.enviando) return;
    const faltan = faltantes(fila);
    if (faltan.length > 0) return envio.fallar(faltan);
    if (sinReglasDeEspecie(fila) && especie.otrasReglas === 0) return envio.fallar([{ campo: "filas[0]", codigo: "PLAN_SIN_NINGUNA" }]);
    const lineas = quita ?? lineasDeConfirmacion(especie, hoy, fila);
    if (quita === null && lineas.length > 0) return setQuita(lineas); // pide la confirmación; el botón del diálogo vuelve a enviar el formulario
    setQuita(null);
    await envio.enviar<{ version?: unknown }>(cuerpoDeEspecie(fila, especie.id, versionBase), (r) => {
      if (typeof r.version !== "number" || !Number.isInteger(r.version)) return false;
      irA(`/mi-plan?guardada=${r.version}`);
      return true;
    });
  }
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- B3: solo frena el envío implícito con Enter; el teclado no activa nada más
    <form className="edicion-form mi-plan-especie" noValidate onSubmit={guardar} onKeyDown={bloquearEnter} aria-labelledby={id("titulo")}>
      <h3 id={id("titulo")}>{especie.nemotecnico}</h3>
      <p className="mi-plan-resumen">{resumenDeFila(fila)}</p>
      <AvisosEspecie especie={especie} fila={fila} bloqueada={bloqueada} />
      <ResumenErrores envio={envio} idDe={idDe} />
      {control?.errorTodo("") ? <p className="edicion-error">{control.errorTodo("")}</p> : null}
      <ComprarVender {...campos} />
      {fila.vender === "SOLO_SI" ? <SoloSiCampos {...campos} /> : null}
      <HastaCampo {...campos} />
      {fila.nota.length > MAX_TEXTO ? <p className="nota aviso" role="status">{T.NOTA_LARGA(fila.nota.length)}</p> : null}
      <Campo id={id("nota")} etiqueta={T.ETIQUETAS.nota} error={error("nota")}>
        <textarea id={id("nota")} rows={2} maxLength={2000} value={fila.nota} onChange={(e) => cambiar({ nota: e.target.value })} {...describir(id("nota"), false, error("nota"))} />
      </Campo>
      <ComoLoLee fila={fila} />
      <BotonGuardar texto={T.GUARDAR_ESPECIE} bloqueada={bloqueada} enviando={envio.enviando} refBoton={abre} />
      <DialogoEspecie lineas={quita} abre={abre} cancelar={() => setQuita(null)} />
    </form>
  );
}
