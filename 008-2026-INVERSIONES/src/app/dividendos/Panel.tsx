/**
 * Lo cobrado en /dividendos: las dos tarjetas de arriba (neto acumulado y rentabilidad del portafolio), los diales y el detalle de lo pagado por
 * especie. Componentes de servidor; todo viene ya en texto (serializar.ts).
 */
import { Detalle, Tabla } from "./Detalle";
import { Dial } from "./Dial";
import * as T from "./textos-dividendos";
import type { FilaPagadoVista, TarjetaVista, VistaDividendos } from "./tipos";

export function Tarjeta({ t }: { readonly t: TarjetaVista }) {
  return (
    <div className="tarjeta">
      <p className="eyebrow">{t.titulo}</p>
      <p className="grande num">{t.valor}</p>
      <p className="nota">{t.nota}</p>
    </div>
  );
}

export function Diales({ vista }: { readonly vista: VistaDividendos }) {
  return (
    <>
      <h3>{T.DIALES_TITULO}</h3>
      {vista.dials.vacio !== null ? <p className="nota">{vista.dials.vacio}</p> : (
        <>
          <div className="g-dial">{vista.dials.items.map((d) => <Dial key={d.clave} dial={d} />)}</div>
          <p className="nota">{vista.dials.nota}</p>
        </>
      )}
      <div className="cuadro"><p>{T.DEFINICION}</p></div>
      <p className="nota">{T.NOTA_DIVIDENDO_SOBRE_PRECIO}</p>
    </>
  );
}

export function Pagado({ vista }: { readonly vista: VistaDividendos }) {
  const fila = (f: FilaPagadoVista) => (
    <tr key={f.especie}>
      <th scope="row">{f.especie}</th><td className="num">{f.pagos}</td><td className="num">{f.ultimoPago}</td><td className="num">{f.neto}</td><td className="num">{f.rentabilidad}</td>
    </tr>
  );
  const { pagado } = vista;
  return (
    <Detalle resumen={T.VER_DETALLE_PAGADO}>
      <h3>{T.PAGADO_TITULO}</h3>
      {pagado.vacio !== null ? <p className="nota">{pagado.vacio}</p> : (
        <Tabla etiqueta={T.PAGADO_TITULO} columnas={T.PAGADO_COLUMNAS} pie={pagado.pie === null ? undefined : <tfoot>{fila(pagado.pie)}</tfoot>}>
          {pagado.filas.map(fila)}
        </Tabla>
      )}
    </Detalle>
  );
}
