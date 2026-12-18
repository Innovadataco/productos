/** La versión vigente y la historia de versiones de los umbrales de las señales. Del servidor. */
import { CAMPOS_SENALES, ETIQUETAS_SENALES, TEXTOS_SENALES } from "./textos-senales";
import type { DatosEdicionSenales } from "./tipos-senales";

export function Vigente({ datos }: { readonly datos: DatosEdicionSenales }) {
  const { vigente } = datos;
  return (
    <section className="senales-bloque senales-vigente" aria-labelledby="t-senales-vigente">
      <h2 id="t-senales-vigente">{vigente === null ? TEXTOS_SENALES.VIGENTE : `${TEXTOS_SENALES.VIGENTE}: ${vigente.version}`}</h2>
      <p>{TEXTOS_SENALES.INTRO}</p>
      {vigente === null ? (
        <p className="nota">{TEXTOS_SENALES.SIN_VERSIONES}</p>
      ) : (
        <dl className="senales-valores">
          {CAMPOS_SENALES.map((campo) => (
            <div key={campo} className="senales-valor">
              <dt>{ETIQUETAS_SENALES[campo]}</dt>
              <dd>{vigente.valores[campo]}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

export function Historia({ datos }: { readonly datos: DatosEdicionSenales }) {
  return (
    <section className="senales-bloque" aria-labelledby="t-senales-historia">
      <h2 id="t-senales-historia">{TEXTOS_SENALES.HISTORIA}</h2>
      {datos.historia.length === 0 ? (
        <p className="nota">{TEXTOS_SENALES.SIN_HISTORIA}</p>
      ) : (
        <ol className="senales-historia">
          {datos.historia.map((v) => (
            <li key={v.version}>
              <span className={v.version === datos.guardada ? "senales-guardada" : undefined}>
                Versión {v.version} · guardada el {v.creada}{v.version === datos.guardada ? ` · ${TEXTOS_SENALES.GUARDADA}` : ""}
              </span>
              <p>{v.resumen}</p>
              <p>Motivo: «{v.motivo}»</p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
