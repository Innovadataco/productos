/**
 * La proyección de pagos en /dividendos: el selector de horizonte (enlaces con ?h=, sin JavaScript), el total bruto con su desglose, la gráfica de
 * barras (lleno = decretado, rayado = supuesto) y el detalle por mes y especie. Los supuestos no son una predicción ni una promesa de pago.
 */
import { Detalle, Tabla } from "./Detalle";
import { ProyeccionBarras } from "./ProyeccionBarras";
import * as T from "./textos-dividendos";
import type { VistaDividendos } from "./tipos";

export function Proyeccion({ vista }: { readonly vista: VistaDividendos }) {
  const p = vista.proyeccion;
  return (
    <>
      <h3>{T.PROYECCION_TITULO}</h3>
      <p className="nota">{T.notaCorte(p.corte, p.periodo, p.hasta)}</p>
      <div className="cuadro">
        <ol>
          <li>{T.PROYECCION_BASE}</li>
          <li>{T.PROYECCION_SUPUESTO}</li>
          <li>{T.PROYECCION_ADVERTENCIA}</li>
        </ol>
      </div>
      <nav aria-label={T.PROYECCION_PERIODO_ETIQUETA}>
        <ul className="periodos">
          {vista.selector.map((o) => (
            <li key={o.clave}><a className="pill" href={o.href} aria-current={o.actual ? "true" : undefined}>{o.texto}</a></li>
          ))}
        </ul>
      </nav>
      <div className="tarjeta total">
        <p className="eyebrow">{T.PROYECCION_TOTAL}</p>
        <p className="grande num">{p.total}</p>
        <p className="desglose"><span className="chip s-ok">Decretado</span><span className="num">{p.decretadoTexto}</span> <span className="chip s-med">Supuesto</span><span className="num">{p.supuestoTexto}</span></p>
      </div>
      <ProyeccionBarras proyeccion={p} />
      {p.sinDecretoAnterior === null ? null : <p className="nota">{p.sinDecretoAnterior}</p>}
      {p.vacia ? null : (
        <Detalle resumen={T.VER_DETALLE_PROYECCION}>
          <Tabla
            etiqueta={T.tituloProyeccion(p.periodo)}
            columnas={T.PROYECCION_COLUMNAS}
            pie={<tfoot><tr><th scope="row">Total decretado</th><td /><td className="num">{p.decretadoTexto}</td><td /></tr><tr><th scope="row">Total supuesto</th><td /><td className="num">{p.supuestoTexto}</td><td /></tr></tfoot>}
          >
            {p.filas.map((f) => (
              <tr key={f.clave}>
                <th scope="row">{f.mes}</th><td className="num">{f.especie}</td><td className="num">{f.bruto}</td><td><span className={f.origen === "Decretado" ? "chip s-ok" : "chip s-med"}>{f.origen}</span></td>
              </tr>
            ))}
          </Tabla>
        </Detalle>
      )}
    </>
  );
}
