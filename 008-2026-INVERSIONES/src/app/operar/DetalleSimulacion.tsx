/**
 * El detalle del resultado de la simulación de /operar, dentro de un `<details>` nativo que nace CERRADO (se abre con el
 * clic o con Enter en el resumen; el navegador pone el foco y el estado). Trae lo que el resultado práctico no pone arriba:
 * el valor de la orden, la comisión, la caja y el valor de las acciones antes y después, la tabla de pesos, las reglas del
 * plan que la orden toca, los avisos y las notas, el análisis del antes y el después con sus escenarios y la lista
 * completa de «Para revisar». Todo es texto del servidor (React escapa). Sin la vista práctica (`abierto`), el detalle
 * queda abierto y es la pantalla de siempre.
 */
import { useId } from "react";
import type { VistaAnalisisSimulacion } from "@/operar/analisis/vista";
import { ORIGEN_COMISION, TEXTOS_SIMULADOR as T } from "./textos-simulador";
import type { VistaFamilia } from "./tipos-simulador";

function Par({ titulo, antes, despues, variacion }: { readonly titulo: string; readonly antes: string; readonly despues: string; readonly variacion?: string | undefined }) {
  return (
    <div className="op-sim-par">
      <dt>{titulo}</dt>
      <dd>{`${T.ANTES}: ${antes}`}</dd>
      <dd>{`${T.DESPUES}: ${despues}`}</dd>
      {variacion === undefined ? null : <dd>{`${T.VARIACION}: ${variacion}`}</dd>}
    </div>
  );
}

/** Los puntos que cambian de rango con la operación: la importancia va en TEXTO (el borde de color solo la apoya) y sin regiones vivas. */
export function ParaRevisar({ a, clase = "op-sim-revisar" }: { readonly a: VistaAnalisisSimulacion | null; readonly clase?: string }) {
  const titulo = useId();
  if (a === null) return null;
  return (
    <>
      <h4 id={titulo}>{T.PARA_REVISAR}</h4>
      {a.paraRevisar.length === 0 ? <p className="nota">{T.SIN_CAMBIOS}</p> : (
        <ol className={clase} aria-labelledby={titulo} role="list">
          {a.paraRevisar.map((x, i) => (
            <li key={`${i}-${x.frase}`} data-importancia={x.nivel.toLowerCase()}>
              <p className="op-sim-importancia">{x.importancia}</p>
              <p>{x.frase}</p>
              <p className="nota">{x.nota}</p>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}

function Analisis({ a }: { readonly a: VistaAnalisisSimulacion | null }) {
  if (a === null) return <p className="nota">{T.SIN_ANALISIS}</p>;
  return (
    <div className="op-sim-analisis">
      <h4>{T.ANALISIS}</h4>
      <dl className="op-sim-cifras">{a.filas.map((f) => <Par key={f.titulo} titulo={f.titulo} antes={f.antes} despues={f.despues} />)}</dl>
      <h4>{T.ESCENARIOS}</h4>
      {a.escenarios.length === 0 ? <p className="nota">{T.SIN_ESCENARIOS}</p> : (
        <>
          <dl className="op-sim-cifras">{a.escenarios.map((f) => <Par key={f.titulo} titulo={f.titulo} antes={f.antes} despues={f.despues} variacion={f.variacion} />)}</dl>
          <h4>{T.PARTIDA}</h4>
          <dl className="op-sim-cifras">{a.partida.map((f) => <Par key={f.titulo} titulo={f.titulo} antes={f.antes} despues={f.despues} />)}</dl>
          <p className="nota">{a.notaCaja}</p>
        </>
      )}
      <div className="op-sim-texto">{a.frases.map((f, i) => <p key={`${i}-${f}`}>{f}</p>)}</div>
      <p className="nota">{a.rotulo}</p>
    </div>
  );
}

export function DetalleSimulacion({ vista, listaCompleta, abierto, oculto = false }: { readonly vista: VistaFamilia; readonly listaCompleta: boolean; readonly abierto: boolean; readonly oculto?: boolean }) {
  const analisis = vista.analisis ?? null;
  return (
    <details className="op-sim-detalle" open={abierto ? true : undefined} hidden={oculto || undefined}>
      <summary>{T.DETALLE}</summary>
      <div className="op-sim-detalle-cuerpo">
        {listaCompleta ? <ParaRevisar a={analisis} clase="op-sim-revisar-todos" /> : null}
        <dl className="op-sim-cifras">
          <div className="op-sim-par"><dt>{T.VALOR_ORDEN}</dt><dd>{vista.valorOrden}</dd></div>
          <div className="op-sim-par">
            <dt>{`${T.COMISION} (${ORIGEN_COMISION[vista.comision.fuente]})`}</dt>
            {vista.comision.valor === null ? null : <dd>{vista.comision.valor}</dd>}
            <dd className="nota">{vista.comision.texto}</dd>
          </div>
          <Par titulo={T.CAJA} antes={vista.cajaAntes} despues={vista.cajaDespues} />
          <Par titulo={T.VALOR_ACCIONES} antes={vista.valorAccionesAntes} despues={vista.valorAccionesDespues} />
        </dl>
        <p className="nota">{vista.cajaFuente}</p>
        <div className="tabla" role="region" aria-labelledby="sim-pesos" tabIndex={0}>
          <table className="angosta">
            <caption id="sim-pesos">{T.PESOS}</caption>
            <thead><tr><th scope="col">{T.ESPECIE}</th><th scope="col">{`Acciones ${T.ANTES}`}</th><th scope="col">{`Acciones ${T.DESPUES}`}</th><th scope="col">{`Peso ${T.ANTES}`}</th><th scope="col">{`Peso ${T.DESPUES}`}</th></tr></thead>
            <tbody>
              {vista.especies.map((e) => (
                <tr key={e.nemotecnico} className={e.operada ? "op-sim-operada" : undefined}>
                  <th scope="row">{e.nemotecnico}</th><td>{e.cantidadAntes}</td><td>{e.cantidadDespues}</td><td>{e.pesoAntes}</td><td>{e.pesoDespues}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <h4>{T.REGLAS}</h4>
        {(vista.reglas ?? []).length === 0 ? <p className="nota">{T.SIN_REGLAS}</p> : (
          <ul className="op-sim-reglas">
            {(vista.reglas ?? []).map((r, i) => (
              <li key={`${i}-${r.texto}`}><p>{r.texto}</p>{r.afectaciones.map((a, j) => <p key={`${j}-${a}`} className="nota">{a}</p>)}</li>
            ))}
          </ul>
        )}
        {vista.avisos.length === 0 ? null : (
          <><h4>{T.AVISOS}</h4><ul className="op-sim-avisos">{vista.avisos.map((a, i) => <li key={`${i}-${a}`}>{a}</li>)}</ul></>
        )}
        {vista.notas.map((n, i) => <p key={`${i}-${n}`} className="nota">{n}</p>)}
        <Analisis a={analisis} />
      </div>
    </details>
  );
}
