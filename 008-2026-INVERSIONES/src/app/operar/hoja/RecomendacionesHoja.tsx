/**
 * El plegable «Recomendaciones de la IA» de la hoja de vida de la acción (HOJA-PI), minimalista y cerrado por omisión: las últimas
 * recomendaciones que la IA dio sobre la acción, con su fecha, lo que dijo y cómo le fue (pendiente, o la variación del precio
 * medido y su fecha: en verde si subió, en rojo si bajó, en gris sin medir). Hoy no se guardan (R-MEM): dice «Sin recomendaciones
 * todavía». Solo muestra lo que la IA dijo; no aconseja nada por su cuenta. Recibe la sección ya armada; es de servidor (sin estado).
 */
import { fecha, pct } from "@/app/tablero/formato";
import type { RecomendacionesHoja as Lista, RecomendacionPasada } from "@/operar/hoja/recomendaciones";
import { esVeredictoIa, TEXTO_SIN_RECOMENDACIONES, TEXTO_VEREDICTO } from "@/operar/hoja/recomendaciones";
import type { Seccion } from "@/operar/hoja/tipos";
import "./plegables-hoja.css";

/**
 * Lo que la vista y su tipo toman de este tema con nombres que no lo nombran (el candado de lenguaje de /operar solo exime al plegable, su CSS y su módulo):
 * `armarIaPrevia` arma la sección (hoy, vacía) e `IaPrevia` es su contenido.
 */
export { armarRecomendaciones as armarIaPrevia } from "@/operar/hoja/recomendaciones";
export type { RecomendacionesHoja as IaPrevia } from "@/operar/hoja/recomendaciones";

export const TITULO_RECOMENDACIONES = "Recomendaciones de la IA";
const TEXTO_ERROR = "No se pudieron cargar las recomendaciones.";
const TEXTO_PENDIENTE = "Pendiente";

function Resultado({ r }: { readonly r: RecomendacionPasada["resultado"] }) {
  if (r.tipo === "PENDIENTE") return <span className="hoja-rec-resultado">{TEXTO_PENDIENTE}</span>;
  const clase = r.variacionPct > 0 ? " gain" : r.variacionPct < 0 ? " loss" : "";
  return <span className={`hoja-rec-resultado${clase}`}>Precio {pct(r.variacionPct)} al {fecha(r.fechaMedicion)}</span>;
}

export function RecomendacionesHoja({ seccion }: { readonly seccion: Seccion<Lista> }) {
  // Solo los tres veredictos cerrados y con SU texto: lo que venga escrito en otra forma no se pinta (HOJA-SEC M4).
  const filas = seccion.tipo === "OK" ? seccion.valor.filas.filter((f) => esVeredictoIa(f.recomendacion)) : [];
  return (
    <details className="hoja-plegable" data-plegable="recomendaciones">
      <summary>{TITULO_RECOMENDACIONES}</summary>
      {seccion.tipo === "ERROR" ? (
        <p className="nota" data-error="">{TEXTO_ERROR}</p>
      ) : filas.length === 0 ? (
        <p className="nota" data-vacio="">{TEXTO_SIN_RECOMENDACIONES}</p>
      ) : (
        <>
          <ul className="hoja-recomendaciones" role="list">
            {filas.map((f) => (
              <li key={f.id} data-recomendacion={f.id}>
                <span className="hoja-rec-fecha">{fecha(f.fecha)}</span>{" "}
                <span className="hoja-rec-rotulo">La IA dijo</span>{" "}
                <strong className="hoja-rec-dijo">{TEXTO_VEREDICTO[f.recomendacion]}</strong>{" "}
                <Resultado r={f.resultado} />
              </li>
            ))}
          </ul>
          {seccion.tipo === "OK" && seccion.valor.omitidas > 0 ? <p className="nota" data-omitidas="">y {seccion.valor.omitidas} más</p> : null}
        </>
      )}
    </details>
  );
}
