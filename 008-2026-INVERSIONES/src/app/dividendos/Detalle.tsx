/**
 * Las piezas de las tablas de /dividendos: un <details> cerrado y la tabla con su caption (solo para lectores de pantalla), sus th scope y su caja
 * que se desplaza con el teclado. Componentes de servidor: sin estado.
 */
import type { ReactNode } from "react";

export function Detalle({ resumen, children }: { readonly resumen: string; readonly children: ReactNode }) {
  return (
    <details>
      <summary>{resumen}</summary>
      {children}
    </details>
  );
}

export function Tabla({ etiqueta, columnas, children, pie }: { readonly etiqueta: string; readonly columnas: readonly string[]; readonly children: ReactNode; readonly pie?: ReactNode }) {
  return (
    <div className="tabla" role="region" aria-label={etiqueta} tabIndex={0}>
      <table>
        <caption className="sr">{etiqueta}</caption>
        <thead>
          <tr>{columnas.map((c, i) => <th key={c} scope="col" className={i === 0 ? undefined : "num"}>{c}</th>)}</tr>
        </thead>
        <tbody>{children}</tbody>
        {pie}
      </table>
    </div>
  );
}
