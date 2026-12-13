"use client";
/**
 * Anular una cuota vigente (D1): se elige la cuota, se escribe por qué (la nota es obligatoria: sin ella el botón queda
 * desactivado) y se envía a POST /api/decretos la MISMA cuota con sus valores y su versión, marcada anulada con su nota. Anular
 * crea una versión nueva `anulada`; nada se borra. Con 201 recarga con «guardada»; con error, el resumen toma el foco.
 */
import { useState, type FormEvent } from "react";
import { ResumenErrores, useEnvio, useHidratado } from "../campos";
import { irA } from "../enviar";
import { TEXTOS_DECRETOS as T } from "./textos-decretos";
import type { DatosEdicionDecretos } from "./tipos-decretos";

export function AnularCuota({ datos }: { readonly datos: DatosEdicionDecretos }) {
  const [elegida, setElegida] = useState("");
  const [nota, setNota] = useState("");
  const hidratado = useHidratado();
  const envio = useEnvio("/api/decretos");
  const cuota = datos.anulables.find((a) => a.id === elegida);

  async function anular(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!cuota || nota.trim() === "") return;
    const { decreto, cuota: c } = cuota;
    const cuerpo = {
      ...decreto, nota: null,
      cuotas: [{ cuota: c.cuota, valorPorAccion: c.valor, fechaEx: c.fechaEx, fechaPago: c.fechaPago, versionBase: c.versionBase, anulada: true, nota: nota.trim() }],
    };
    await envio.enviar<{ estado?: unknown }>(cuerpo, (r) => {
      if (r.estado !== "APLICADO" && r.estado !== "SIN_CAMBIOS") return false;
      irA(`/edicion/decretos?guardada=${r.estado === "APLICADO" ? "1" : "sin-cambios"}`);
      return true;
    });
  }

  if (datos.anulables.length === 0) return <p className="nota">{T.SIN_ANULABLES}</p>;
  return (
    <form className="tarjeta decretos-anular" noValidate onSubmit={anular} aria-label={T.ANULAR}>
      <ResumenErrores envio={envio} idDe={() => undefined} />
      <div className="edicion-campo">
        <label htmlFor="decreto-cuota-anular">{T.CUOTA_A_ANULAR}</label>
        <select id="decreto-cuota-anular" value={elegida} onChange={(e) => setElegida(e.target.value)}>
          <option value="">{T.ELIJA_CUOTA}</option>
          {datos.anulables.map((a) => <option key={a.id} value={a.id}>{a.etiqueta}</option>)}
        </select>
      </div>
      <div className="edicion-campo">
        <label htmlFor="decreto-nota-anulacion">{T.NOTA_ANULACION}</label>
        <textarea id="decreto-nota-anulacion" rows={2} placeholder={T.NOTA_ANULACION_EJEMPLO} value={nota} onChange={(e) => setNota(e.target.value)} />
      </div>
      <div className="acciones">
        <button type="submit" className="edicion-boton" disabled={!hidratado || !cuota || nota.trim() === ""} aria-busy={envio.enviando}>{T.ANULAR}</button>
      </div>
      <p className="edicion-estado" role="status">{envio.enviando ? T.ANULANDO : ""}</p>
    </form>
  );
}
