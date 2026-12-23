/**
 * Pantalla /dividendos: lo cobrado, lo decretado y lo que dice Yahoo (fuente NO oficial), solo para el dueño. Componente de servidor: sin estado,
 * sin formularios ni botones (el horizonte de la proyección son enlaces con ?h=). Todo viene ya en texto (serializar.ts). Las tablas viven dentro
 * de <details> cerrados, con su caption y sus th scope; las tarjetas de Yahoo dicen «Fuente no oficial» y, si algo no cuadra, «por verificar».
 * La sección de esperados (prop `esperados`, opcional) va antes de la proyección y no cambia ninguna cifra: sin la prop, la pantalla es la de siempre.
 */
import { Encabezado } from "../_plan/Encabezado";
import { Esperados } from "./Esperados";
import { Diales, Pagado, Tarjeta } from "./Panel";
import { Proyeccion } from "./Proyeccion";
import { Usd } from "./Usd";
import { Yahoo } from "./Yahoo";
import { EYEBROW, PIE, TITULO, TITULO_BLOQUE_ESPERADOS, USD_TITULO as T_USD_TITULO } from "./textos-dividendos";
import type { SeccionEsperadosVista } from "./serializar-esperados";
import type { VistaDividendos } from "./tipos";
import "../_plan/plan.css";
import "./dividendos.css";

export function Dividendos({ vista, esperados }: { readonly vista: VistaDividendos; readonly esperados?: SeccionEsperadosVista }) {
  return (
    <>
      {/* Explícito: /dividendos es solo del dueño (exigirDueno en la página), y ve «Dividendos» y «Configuración». */}
      <Encabezado actual="dividendos" soloLectura={false} />
      <main className="wrap plan dividendos">
        <section className="hero plan-hero" aria-labelledby="t-hero">
          <div className="eyebrow">{`${EYEBROW} · corte ${vista.corte}`}</div>
          <h1 id="t-hero">{TITULO}</h1>
          {vista.avisos.map((a) => <p key={a} className="nota aviso">{a}</p>)}
        </section>
        <section className="bloque" aria-labelledby="t-cobrado">
          <h2 id="t-cobrado" className="sr">Lo cobrado</h2>
          <div className="g-tarj">
            <Tarjeta t={vista.netoAcumulado} />
            <Tarjeta t={vista.rentabilidad} />
          </div>
          <Diales vista={vista} />
          <Pagado vista={vista} />
        </section>
        <section className="bloque" aria-labelledby="t-yahoo">
          <h2 id="t-yahoo" className="sr">Historial de Yahoo</h2>
          <Yahoo vista={vista} />
        </section>
        {vista.enUsd === null ? null : (
          <section className="bloque" aria-labelledby="t-usd">
            <h2 id="t-usd" className="sr">{T_USD_TITULO}</h2>
            <Usd bloque={vista.enUsd} />
          </section>
        )}
        {esperados === undefined ? null : (
          <section className="bloque" aria-labelledby="t-esperados">
            <h2 id="t-esperados" className="sr">{TITULO_BLOQUE_ESPERADOS}</h2>
            <Esperados seccion={esperados} />
          </section>
        )}
        <section className="bloque" aria-labelledby="t-proyeccion">
          <h2 id="t-proyeccion" className="sr">Proyección de pagos</h2>
          <Proyeccion vista={vista} />
        </section>
      </main>
      <footer className="wrap plan pie"><p>{PIE}</p></footer>
    </>
  );
}
