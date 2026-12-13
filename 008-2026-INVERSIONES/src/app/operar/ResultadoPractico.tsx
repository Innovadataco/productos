/**
 * El resultado práctico del simulador de /operar: el foco, arriba, para analizar y decidir; lo largo queda en el detalle. Todo
 * es TEXTO ya armado por el servidor (src/app/operar/practico/vista.ts; React escapa): datos y hechos calculados, nunca un
 * consejo; el precio va como sensibilidad. Los glifos (⚠) van con `aria-hidden`; la tabla lleva `caption`, `th scope` y su
 * envoltorio con foco para desplazarla a 375 px; no hay regiones vivas. El botón «Explicar con IA» (`boton`) va justo
 * después de la lista de «Dónde mirar», donde estaba la lista de siempre.
 */
import { useId, type ReactNode } from "react";
import { AvisoTick } from "./AvisoTick";
import type { BloqueLineas, VistaPractica } from "./practico/tipos";
import type { Modo } from "./modo-resultado";
import { TEXTOS_SIMULADOR as T } from "./textos-simulador";

/** El glifo ⚠ va oculto al lector; «Aviso:» (solo para el lector, `.sr`) dice lo que el glifo dice a la vista (1.3.1). */
const Alerta = () => <><span aria-hidden="true">⚠</span><span className="sr">Aviso: </span></>;

/** Un título y sus líneas. Sin `aria-labelledby`: el h4 va justo antes de su lista y la sección no es un hito que haya que nombrar. `role=list` donde la viñeta se quita. */
function Lineas({ b, alerta = false, clase, oculto = false }: { readonly b: BloqueLineas; readonly alerta?: boolean; readonly clase?: string; readonly oculto?: boolean }) {
  return (
    <section className={clase} hidden={oculto || undefined}>
      <h4>{b.titulo}</h4>
      <ul className="op-sim-lineas" role={alerta ? "list" : undefined}>{b.lineas.map((l, i) => <li key={`${i}-${l}`}>{alerta ? <><Alerta />{" "}</> : null}{l}</li>)}</ul>
    </section>
  );
}

/** Los datos al día: una sola línea visible y, en un `<details>` chico y cerrado, de dónde y de cuándo es cada dato. */
function Datos({ d, soloAccion }: { readonly d: VistaPractica["datos"]; readonly soloAccion: boolean }) {
  const fuentes = soloAccion ? d.fuentes.lineasAccion : d.fuentes.lineas;
  return (
    <section className="op-sim-datos">
      <h4>{d.titulo}</h4>
      <p className="op-sim-datos-linea">{soloAccion ? d.lineaAccion : d.linea}</p>
      <details className="op-sim-fuentes">
        <summary>{d.fuentes.titulo}</summary>
        <ul className="op-sim-lineas">{fuentes.map((l, i) => <li key={`${i}-${l}`}>{l}</li>)}</ul>
      </details>
    </section>
  );
}

function DondeMirar({ d, boton, oculto }: { readonly d: VistaPractica["dondeMirar"]; readonly boton: ReactNode; readonly oculto: boolean }) {
  return (
    <section hidden={oculto || undefined}>
      <h4>{d.titulo}</h4>
      {d.items.length === 0 ? null : (
        <ol className="op-sim-revisar" role="list">
          {d.items.map((x, i) => (
            <li key={`${i}-${x.frase}`} data-importancia={x.nivel}>
              <p className="op-sim-importancia">{x.importancia}</p>
              <p>{x.frase}</p>
            </li>
          ))}
        </ol>
      )}
      {d.vacio === null ? null : <p className="nota">{d.vacio}</p>}
      {d.mas === null ? null : <p className="nota">{d.mas}</p>}
      {boton}
    </section>
  );
}

/**
 * La tabla de precios con sus notas. Las notas llevan el rótulo del salto de precio y el aviso del borde (`conTick`) solo si la
 * decisión no los trae: están UNA sola vez en toda la pantalla. La región de la tabla se describe con sus notas.
 */
function Sensibilidad({ s, conCaja, conTick }: { readonly s: VistaPractica["sensibilidad"]; readonly conCaja: boolean; readonly conTick: boolean }) {
  const id = useId();
  const idNotas = `${id}-notas`;
  const tick = conTick ? s.tick : null;
  const hayNotas = s.notas.length > 0 || tick !== null;
  return (
    <>
      <div className="tabla" role="region" aria-labelledby={id} aria-describedby={hayNotas ? idNotas : undefined} tabIndex={0}>
        <table className="angosta op-sim-sensibilidad">
          <caption id={id}>{s.titulo}</caption>
          <thead>
            <tr><th scope="col">{T.FRENTE_LIMITE}</th><th scope="col">{s.encabezados.precio}</th><th scope="col">{s.encabezados.comision}</th><th scope="col">{s.encabezados.resultado}</th></tr>
          </thead>
          <tbody>
            {s.filas.map((f) => (
              <tr key={f.etiqueta} className={f.esLimite ? "op-sim-operada" : undefined}>
                <th scope="row">{f.etiqueta}</th><td>{f.precio}</td><td>{f.comision}</td><td>{f.resultado}{conCaja && f.superaCaja ? T.PASA_LA_CAJA : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {hayNotas ? (
        <div id={idNotas} data-notas-tabla="sensibilidad">
          {s.notas.map((n, i) => <p key={`${i}-${n}`} className="nota">{n}</p>)}
          {tick === null ? null : <AvisoTick rotulo={tick.rotulo} enBorde={tick.enBorde} />}
        </div>
      ) : null}
    </>
  );
}

function Resumen({ r, soloAccion }: { readonly r: VistaPractica["resumen"]; readonly soloAccion: boolean }) {
  const lineas = soloAccion ? r.lineasAccion : r.lineas;
  const avisos = soloAccion ? r.avisosAccion : r.avisos;
  return (
    <section>
      <h4>{r.titulo}</h4>
      <ul className="op-sim-lineas">{lineas.map((l, i) => <li key={`${i}-${l}`}>{l}</li>)}</ul>
      {avisos.length === 0 ? null : <ul className="op-sim-lineas op-sim-avisos-practico" role="list">{avisos.map((a, i) => <li key={`${i}-${a}`}><Alerta /> {a}</li>)}</ul>}
    </section>
  );
}

/** Lo que el resumen y los datos dicen de la orden: el titular, el resumen, los datos, su plan, dónde mirar, el riesgo y su precio límite. */
function Orden({ p, boton, soloAccion }: { readonly p: VistaPractica; readonly boton: ReactNode; readonly soloAccion: boolean }) {
  return (
    <>
      <p className="op-sim-titular">{p.titular}</p>
      <Resumen r={p.resumen} soloAccion={soloAccion} />
      <Datos d={p.datos} soloAccion={soloAccion} />
      {p.suPlan === undefined ? null : <Lineas b={p.suPlan} alerta={p.suPlan.alerta} clase="op-sim-plan" oculto={soloAccion} />}
      <DondeMirar d={p.dondeMirar} boton={boton} oculto={soloAccion} />
      <Lineas b={p.riesgo} oculto={soloAccion} />
      <Lineas b={p.limite} />
    </>
  );
}

/**
 * `modo`: «La acción sola» (el titular, el resumen sin caja ni peso, los datos sin caja ni plan, su precio límite, la tabla de precios, la
 * historia y la proyección) o «Con mi plan y portafolio» (además, su plan, dónde mirar con el botón, el riesgo del portafolio y la caja). Lo que el modo no
 * muestra se ESCONDE (`hidden`), no se desmonta: así cambiar de modo no pierde la explicación de la IA pedida ni el detalle abierto.
 *
 * D-039 fase 1: esta pantalla es SOLO la de la familia (la vista práctica de siempre); el dueño ya no pasa por aquí: ve la zona de decisión sola
 * (`Simulador.tsx`). `selector` es el selector de modo, que esta pantalla ubica.
 */
export function ResultadoPractico({ p, boton, modo, selector }: {
  readonly p: VistaPractica; readonly boton: ReactNode; readonly modo: Modo; readonly selector: ReactNode;
}) {
  const soloAccion = modo === "accion";
  return (
    <>
      {selector}
      <Orden p={p} boton={boton} soloAccion={soloAccion} />
      <Sensibilidad s={p.sensibilidad} conCaja={!soloAccion} conTick />
      <Lineas b={p.historia} />
      <Lineas b={p.proyeccion} />
    </>
  );
}
