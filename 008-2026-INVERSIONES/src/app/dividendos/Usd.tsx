/**
 * Los decretos en USD de /dividendos (DIV-USD): una tabla aparte, con el valor en dólares tal como lo publicó la fuente oficial, SIN convertir, y la
 * nota que dice que no entran a lo pagado, a los controles de Yahoo ni a la proyección (son en pesos). Componente de servidor; todo viene en texto.
 */
import { Tabla } from "./Detalle";
import * as T from "./textos-dividendos";
import type { BloqueUsdVista } from "./tipos";

export function Usd({ bloque }: { readonly bloque: BloqueUsdVista }) {
  return (
    <>
      <h3>{T.USD_TITULO}</h3>
      <p className="nota">{bloque.nota}</p>
      <Tabla etiqueta={T.USD_TITULO} columnas={T.USD_COLUMNAS}>
        {bloque.filas.map((f) => (
          <tr key={f.clave}>
            <th scope="row">{f.especie}</th><td className="num">{f.cuota}</td><td className="num">{f.valor}</td><td className="num">{f.fechaEx}</td><td className="num">{f.fechaPago}</td>
          </tr>
        ))}
      </Tabla>
    </>
  );
}
