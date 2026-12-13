/**
 * «Riesgo y puntos para revisar» en el tablero (BORRADO de /analisis): una sección PLEGADA y minimalista, de solo lectura. Con
 * ella cerrada se ve cuántos puntos hay. Dentro: «Para revisar» (cada punto con su umbral a la vista), los avisos de la historia
 * de precios, la concentración, la volatilidad del portafolio, la matriz de correlación y el efecto de una caída. Sin estado ni
 * formularios; los títulos de sus partes son h2 (el <summary> no es un encabezado: así no se salta de h1 a h3); las tablas se desplazan en su caja con el teclado. Los textos vienen ya armados (vista.ts).
 */
import { FechaDato, FechaDatoCompuesta } from "../../_comun/fecha-dato/FechaDato";
import { NOTA_VOLATILIDAD, PIE_RIESGO, SIN_PUNTOS, SIN_RIESGO_CALCULADO, TITULO } from "./textos";
import type { VistaRiesgo } from "./vista";
import "./riesgo.css";

/**
 * Las líneas de texto con su llave: el propio texto (no su lugar en la lista); si un texto se repite, la repetición lleva su número
 * para que las llaves sigan siendo únicas. Puro.
 */
export function conLlave(textos: readonly string[]): readonly { readonly llave: string; readonly texto: string }[] {
  const vistos = new Map<string, number>();
  return textos.map((texto) => {
    const veces = vistos.get(texto) ?? 0;
    vistos.set(texto, veces + 1);
    return { llave: veces === 0 ? texto : `${texto}#${veces + 1}`, texto };
  });
}

function resumenDe(r: VistaRiesgo | null): string {
  if (r === null) return "no se pudo calcular";
  if (r.puntos.length === 0) return "ningún punto";
  return r.puntos.length === 1 ? "1 punto" : `${r.puntos.length} puntos`;
}

function Matriz({ r }: { readonly r: VistaRiesgo }) {
  const m = r.portafolio.matriz;
  if (m === null) return <p className="nota">Sin correlación: no hay historia común suficiente.</p>;
  return (
    <div className="tabla" role="region" aria-label="Matriz de correlación" tabIndex={0}>
      <table className="riesgo-matriz">
        <caption className="sr">Matriz de correlación de los retornos diarios de precio</caption>
        <thead><tr><th scope="col">Especie</th>{m.nombres.map((x, k) => <th key={m.ids[k]} scope="col" className="num">{x}</th>)}</tr></thead>
        <tbody>
          {m.filas.map((f) => (
            <tr key={f.id}><th scope="row">{f.nombre}</th>{f.celdas.map((c, k) => <td key={m.ids[k]} className="num">{c}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Puntos({ r }: { readonly r: VistaRiesgo }) {
  return (
    <>
      <h2 id="riesgo-puntos">Para revisar</h2>
      {r.puntos.length === 0
        ? <p className="nota">{SIN_PUNTOS}</p>
        : <ul className="riesgo-puntos" aria-labelledby="riesgo-puntos">{conLlave(r.puntos.map((p) => p.texto)).map(({ llave }, k) => <li key={llave}><p>{r.puntos[k]!.texto}</p><p className="riesgo-umbral">{r.puntos[k]!.umbral}</p></li>)}</ul>}
      {r.avisos.length === 0 ? null : (
        <>
          <h2 id="riesgo-avisos">Avisos de la historia de precios</h2>
          <ul className="riesgo-lista" aria-labelledby="riesgo-avisos">{conLlave(r.avisos).map(({ llave, texto }) => <li key={llave}>{texto}</li>)}</ul>
        </>
      )}
    </>
  );
}

function Composicion({ r }: { readonly r: VistaRiesgo }) {
  const c = r.composicion;
  return (
    <div className="riesgo-composicion">
      <h2 id="riesgo-composicion">Composición</h2>
      <ul className="riesgo-lista" aria-labelledby="riesgo-composicion">
        {c.filas.map((f) => (
          <li key={f.id}>
            <strong>{f.nombre}</strong>: {f.valor}{f.peso === null ? null : ` · ${f.peso}`}
            {f.procedencia ? <>{" "}<FechaDato procedencia={f.procedencia} etiqueta="Valor de unidad" /></> : null}
          </li>
        ))}
        {c.total === null ? null : <li><strong>Total</strong>: {c.total}</li>}
      </ul>
      {c.procedenciaAcciones ? <p className="nota">Acciones valoradas con los cierres: <FechaDatoCompuesta compuesta={c.procedenciaAcciones} /></p> : null}
      {c.sinValor ? <p className="nota aviso">{c.sinValor}</p> : null}
      <p className="nota">{c.nota}</p>
    </div>
  );
}

function Portafolio({ r }: { readonly r: VistaRiesgo }) {
  const p = r.portafolio;
  return (
    <>
      <Composicion r={r} />
      <h2 id="riesgo-concentracion">Concentración</h2>
      <ul className="riesgo-lista" aria-labelledby="riesgo-concentracion">{conLlave(p.concentracion).map(({ llave, texto }) => <li key={llave}>{texto}</li>)}</ul>
      <h2 id="riesgo-volatilidad">{`${r.titulos.volatilidad} del portafolio`}</h2>
      <p><strong>{p.volatilidad}</strong>{p.ventana ? ` · ${p.ventana}` : null}{p.cubierta ? ` ${p.cubierta}` : null}</p>
      <h2 id="riesgo-correlacion">Correlación</h2>
      <Matriz r={r} />
      <h2 id="riesgo-caida">Efecto de una caída</h2>
      <p className="nota">Si cada especie cae como en su mayor caída histórica (las demás quietas), así cambia el valor de las acciones:</p>
      {p.efectos.length === 0
        ? <p className="nota">Sin especies con historia propia.</p>
        : <ul className="riesgo-lista" aria-labelledby="riesgo-caida">{p.efectos.map((e) => <li key={e.id}><strong>{e.nombre}</strong>: {e.pesos}{e.fraccion === null ? null : ` (${e.fraccion} del valor de las acciones)`}</li>)}</ul>}
      <p className="nota">{NOTA_VOLATILIDAD}</p>
    </>
  );
}

/** `riesgo`: null si no se pudo calcular (se dice, sin cifras inventadas). */
export function Riesgo({ riesgo }: { readonly riesgo: VistaRiesgo | null }) {
  return (
    <details className="riesgo" id="riesgo" data-plegable="riesgo">
      <summary>{`${TITULO} · ${resumenDe(riesgo)}`}</summary>
      <div className="riesgo-cuerpo">
        {riesgo === null ? <p className="nota">{SIN_RIESGO_CALCULADO}</p> : <><Puntos r={riesgo} /><Portafolio r={riesgo} /><p className="nota">{PIE_RIESGO}</p></>}
      </div>
    </details>
  );
}
