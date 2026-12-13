"use client";
/**
 * La parte editable de /mi-plan: el estado de TODAS las filas y de los generales vive aquí, para que «Guardar todo el plan»
 * guarde lo que el dueño ve (con sus ediciones sin guardar) en UNA versión. Cada fila y los generales siguen teniendo su
 * propio «Guardar»; este componente no envía nada por sí mismo. Las especies de solo lectura (su fila no representa fielmente sus
 * reglas) se ven tal cual y no entran en «Guardar todo»: sus reglas quedan intactas.
 */
import { useState } from "react";
import { useEnvio } from "../edicion/campos";
import { EspecieFormulario } from "./EspecieFormulario";
import { EspecieSoloLectura } from "./EspecieSoloLectura";
import { GeneralesFormulario } from "./GeneralesFormulario";
import { GuardarTodo } from "./GuardarTodo";
import { cuerpoDeTodo, problemasDeTodo, lineasDeConfirmacion } from "./formulario";
import { sinGenerales, useGenerales } from "./generales-estado";
import { TEXTOS_MI_PLAN as T } from "./textos";
import type { DatosMiPlan, FilaFormulario } from "./tipos";

export function PlanEditable({ datos }: { readonly datos: DatosMiPlan }) {
  const bloqueada = datos.programada !== null;
  const [filas, setFilas] = useState<Readonly<Record<string, FilaFormulario>>>(() => Object.fromEntries(datos.especies.map((e) => [e.id, e.fila])));
  const generales = useGenerales(datos.generales);
  const envio = useEnvio("/api/plan/mi-plan");
  const editables = datos.especies.filter((e) => !e.soloTecnico);
  const lista = editables.map((e) => ({ id: e.id, fila: filas[e.id]! }));
  const textosGenerales = generales.excepciones.map((e) => e.texto);
  const hayOtras = datos.especies.some((e) => e.soloTecnico || e.conservadas.length > 0) || datos.generalesConservadas.length > 0;

  return (
    <>
      <GuardarTodo
        envio={envio}
        bloqueada={bloqueada}
        especies={editables}
        filas={filas}
        lineas={() => editables.flatMap((e) => lineasDeConfirmacion(e, datos.hoy, filas[e.id]!))}
        problemas={() => problemasDeTodo(lista, !sinGenerales(generales) || hayOtras)}
        cuerpo={() => cuerpoDeTodo(datos.versionBase, lista, { minimo: generales.minimo, excepciones: textosGenerales.map((t) => t.trim()).filter((t) => t !== ""), sinTopeDePeso: generales.sinTope })}
      />
      <section aria-labelledby="mp-generales">
        <h2 id="mp-generales">{T.GENERALES}</h2>
        <GeneralesFormulario versionBase={datos.versionBase} bloqueada={bloqueada} generales={datos.generales} origen={datos.generalesOrigen} conservadas={datos.generalesConservadas} textoMinimo={datos.generalesTextoMinimo} otrasReglas={datos.generalesOtras} control={{ estado: generales, errorTodo: envio.errorDe }} />
      </section>
      <section aria-labelledby="mp-especies">
        <h2 id="mp-especies">{T.ESPECIES}</h2>
        {datos.especies.length === 0 ? <p className="nota">{T.SIN_ESPECIES}</p> : null}
        {datos.especies.map((e) => e.soloTecnico ? <EspecieSoloLectura key={e.id} especie={e} /> : (
          <EspecieFormulario
            key={e.id}
            versionBase={datos.versionBase}
            hoy={datos.hoy}
            bloqueada={bloqueada}
            especie={e}
            control={{
              fila: filas[e.id]!,
              cambiar: (cambio) => setFilas((fs) => ({ ...fs, [e.id]: { ...fs[e.id]!, ...cambio } })),
              errorTodo: (campo) => envio.errorDe(campo === "" ? `filas[${editables.indexOf(e)}]` : `filas[${editables.indexOf(e)}].${campo}`),
            }}
          />
        ))}
      </section>
    </>
  );
}
