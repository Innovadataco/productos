"use client";
/**
 * El formulario de una versión NUEVA de los umbrales de las señales del simulador: los seis umbrales (porcentajes o días) precargados con la vigente, más el
 * motivo. Envía a POST /api/senales/umbrales el cuerpo anidado {umbrales, motivo, versionBase} con la versión vigente que vio (el servidor lo lee y lo valida
 * contra los rangos de las señales); con 201 recarga la página con la versión guardada; con error, el resumen toma el foco y cada campo queda marcado. Los
 * porcentajes se escriben como en la ficha («1,5»). Sin versión vigente no hay formulario: no habría versión de partida.
 */
import { useState, type FormEvent } from "react";
import { BotonEnviar, Campo, ResumenErrores, describir, useEnvio } from "../campos";
import { irA } from "../enviar";
import { AYUDAS_SENALES, CAMPOS_SENALES, ETIQUETAS_SENALES, TEXTOS_SENALES, mensajeSenales } from "./textos-senales";
import type { DatosEdicionSenales, ValoresSenales } from "./tipos-senales";

const idDe = (campo: string): string => `senales-${campo}`;
/** Los controles del formulario: lo demás (la versión de partida, el cuerpo) no tiene dónde enlazarse. */
const TIENE_CONTROL: ReadonlySet<string> = new Set<string>([...CAMPOS_SENALES, "motivo"]);

export function FormularioSenales({ datos }: { readonly datos: DatosEdicionSenales }) {
  const vigente = datos.vigente;
  const [valores, setValores] = useState<ValoresSenales | null>(vigente === null ? null : vigente.valores);
  const [motivo, setMotivo] = useState("");
  const envio = useEnvio("/api/senales/umbrales");
  if (vigente === null || valores === null) return null;
  const campos = envio.estado.tipo === "error" ? envio.estado.campos : [];
  const errorDe = (campo: string): string | undefined => {
    const e = campos.find((c) => c.campo === campo);
    return e ? mensajeSenales(e.codigo) : undefined;
  };

  async function guardar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    await envio.enviar<{ version?: unknown }>({ umbrales: valores, motivo, versionBase: vigente!.version }, (r) => {
      if (typeof r.version !== "number" || !Number.isInteger(r.version)) return false;
      irA(`/edicion/senales?guardada=${r.version}`);
      return true;
    });
  }

  return (
    <form className="edicion-form" noValidate onSubmit={guardar} aria-labelledby="t-senales-nueva">
      <h2 id="t-senales-nueva">{TEXTOS_SENALES.NUEVA}</h2>
      <ResumenErrores envio={envio} idDe={(campo) => (TIENE_CONTROL.has(campo) ? idDe(campo) : undefined)} />
      {CAMPOS_SENALES.map((campo) => (
        <Campo key={campo} id={idDe(campo)} etiqueta={ETIQUETAS_SENALES[campo]} ayuda={AYUDAS_SENALES[campo]} error={errorDe(campo)}>
          <input
            id={idDe(campo)}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={valores[campo]}
            onChange={(e) => setValores((v) => (v === null ? v : { ...v, [campo]: e.target.value }))}
            {...describir(idDe(campo), true, errorDe(campo))}
          />
        </Campo>
      ))}
      <Campo id={idDe("motivo")} etiqueta={ETIQUETAS_SENALES.motivo} error={errorDe("motivo")}>
        <textarea id={idDe("motivo")} rows={3} maxLength={2000} required value={motivo} onChange={(e) => setMotivo(e.target.value)} {...describir(idDe("motivo"), false, errorDe("motivo"))} />
      </Campo>
      <BotonEnviar texto={TEXTOS_SENALES.GUARDAR} enviando={envio.enviando} estado={TEXTOS_SENALES.GUARDANDO} />
    </form>
  );
}
