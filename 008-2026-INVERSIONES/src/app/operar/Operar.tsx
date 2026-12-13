/**
 * Pantalla /operar (frente operar-informe, hito O1 de la fase E): el informe para el día de operar, determinista y sin
 * IA. El aviso fijo arriba; después el estado del portafolio, sus reglas hoy, las fechas de los próximos días y el
 * enlace a los escenarios (no se recalculan aquí). Componente del servidor; la sección «¿Y si…?» (Simulador) es de cliente; al dueño su simulación se guarda con un número (la familia no guarda nada).
 * `explicarIa` (lo decide la página: solo el dueño, con los dos interruptores de la IA) deja que el simulador ofrezca «Explicar con IA».
 */
import { Encabezado } from "../_plan/Encabezado";
import { Estado } from "./Estado";
import { HojaDeVida } from "./hoja/HojaDeVida";
import type { EstadoHoja } from "./hoja/tipos-vista";
import { Fechas } from "./Fechas";
import { Reglas } from "./Reglas";
import { Simulador } from "./Simulador";
import { AVISO_DECISION, PIE_OPERAR, textoDelDia, textoPrecios, textoPreciosAtrasados } from "./textos";
import type { VistaOperar } from "./tipos";
import "../_plan/plan.css";
import "./operar.css";
import "./simulador.css";

function Portada({ vista }: { readonly vista: VistaOperar }) {
  return (
    <section className="hero plan-hero" aria-labelledby="t-hero">
      <div className="eyebrow">{textoDelDia(vista.hoy)}</div>
      <h1 id="t-hero">Informe para operar</h1>
      <p>Lo que dice su plan frente a los últimos cierres, el estado de sus especies y las fechas que se acercan.</p>
      {/* Contenido del servidor, presente al cargar: sin región viva (role=status solo anuncia cambios posteriores). */}
      <div className="op-aviso" role="note" aria-label="Aviso">
        <p>{AVISO_DECISION}</p>{" "}
        <p className="op-precios">{textoPrecios(vista.referencia)}</p>
        {vista.preciosAtrasados && vista.referencia ? <>{" "}<p className="aviso">{textoPreciosAtrasados(vista.referencia)}</p></> : null}
      </div>
    </section>
  );
}

function Escenarios() {
  return (
    <section className="bloque" aria-labelledby="t-escenarios">
      <div className="cabeza"><div><div className="eyebrow">Rangos posibles</div><h2 id="t-escenarios">Escenarios</h2></div></div>
      <p>Los rangos de los escenarios están en <a href="/proyecciones">Proyecciones</a>; aquí no se recalculan.</p>
    </section>
  );
}

/**
 * `hoja` (H10): la hoja de vida de la acción elegida con `?especie=`; solo la ve el dueño (la familia no la recibe y, si se le pasara, aquí tampoco se pinta) y va ANTES
 * del simulador. `elegida` es el valor de `?especie=` y `reintento` el de `?reintento=` (para «Reintentar») y `simular` la acción con que se abre el simulador (`?simular=`).
 */
export function Operar({ vista, soloLectura = false, explicarIa = false, hoja, elegida, reintento = 0, simular }: {
  readonly vista: VistaOperar; readonly soloLectura?: boolean; readonly explicarIa?: boolean; readonly hoja?: EstadoHoja; readonly elegida?: string; readonly reintento?: number; readonly simular?: string;
}) {
  return (
    <>
      <Encabezado actual="operar" soloLectura={soloLectura} />
      <main className="wrap plan operar">
        <Portada vista={vista} />
        <Estado estado={vista.estado} referencia={vista.referencia} />
        <Reglas reglas={vista.reglas} preciosAtrasados={vista.preciosAtrasados} />
        <Fechas fechas={vista.fechas} hoy={vista.hoy} hasta={vista.hasta} />
        {soloLectura || hoja === undefined ? null : <HojaDeVida estado={hoja} especies={vista.especies ?? []} elegida={elegida ?? null} reintento={reintento} />}
        {vista.especies === undefined ? null : <Simulador especies={vista.especies} explicar={explicarIa} esDueno={!soloLectura} {...(simular === undefined ? {} : { especieInicial: simular })} />}
        <Escenarios />
        <footer className="pie"><p>{PIE_OPERAR}</p></footer>
      </main>
    </>
  );
}
