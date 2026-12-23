/**
 * INV-SPEC-18 · F4 · La sección «Esperado · estimado · no es caja» de /dividendos. Componente de servidor: sin estado, sin script, sin botones y sin tocar la base.
 * Todo texto sale de src/esperados/textos.ts o de la vista ya armada (serializar-esperados.ts) y lo escapa React; ningún HTML se interpreta.
 * - A la vista siempre: el título (h3), las dos notas, el aviso de descartes y por revisar, el vacío o el error. Solo la tabla va en un <details> CERRADO.
 * - La tabla: Especie, Fecha de pago, Valor esperado, Acciones, Cómo se calculó. A 480 px o menos cada fila es una tarjeta (misma <table>, ver dividendos.css).
 * - Un esperado NO es caja ni un total: nada de esto se suma a otra pantalla.
 */
import { NOTA_USD_SIN_CONVERTIR } from "@/datos-oficiales/decretos/moneda";
import * as T from "@/esperados/textos";
import { Detalle } from "./Detalle";
import type { EsperadoVista, SeccionEsperadosVista } from "./serializar-esperados";

const ETIQUETA_TABLA = "Valor esperado por especie y fecha de pago";
/** Las columnas que van a la derecha (cifras y fechas): todas menos la primera y la última. */
const COLUMNAS_NUMERICAS: ReadonlySet<number> = new Set([1, 2, 3]);
/** Las etiquetas que piden atención (por confirmar, vencido, provisional): llevan el color ámbar y un «!», sin depender solo del color. */
const PIDEN_ATENCION: ReadonlySet<string> = new Set([T.RETENCION_POR_CONFIRMAR, T.ETIQUETA_VENCIDO, T.PROVISIONAL_SIN_TRM]);
const esDeAtencion = (etiqueta: string): boolean => PIDEN_ATENCION.has(etiqueta) || etiqueta.startsWith("provisional");

/** Las acciones: la cantidad y, si todavía pueden cambiar, el aviso como línea de texto pequeña debajo (NO es un chip). */
function Acciones({ texto }: { readonly texto: string }) {
  const i = texto.indexOf(T.ACCIONES_PUEDEN_CAMBIAR);
  if (i < 0) return <>{texto}</>;
  return (
    <>
      {texto.slice(0, i).replace(/[\s·]+$/u, "")}
      <span className="ex-aviso">{T.ACCIONES_PUEDEN_CAMBIAR}</span>
    </>
  );
}

/** El valor esperado. Sin valor en pesos (un USD sin ninguna TRM) pinta «—», nunca «$ 0», y el bruto en dólares debajo. */
function Valor({ fila }: { readonly fila: EsperadoVista }) {
  if (fila.neto !== null && fila.neto !== T.SIN_CIFRA) return <>{fila.neto}</>;
  return (
    <>
      <span aria-hidden="true">{T.SIN_CIFRA}</span>
      {fila.etiquetas.includes(NOTA_USD_SIN_CONVERTIR) ? <span className="sr">{NOTA_USD_SIN_CONVERTIR}</span> : null}
      {fila.bruto === null ? null : <span className="ex-aviso">{fila.bruto}</span>}
    </>
  );
}

/** «Cómo se calculó»: las etiquetas como chips (el «!» es decoración: la palabra lleva el significado) y cuándo se calculó. */
function Calculo({ fila }: { readonly fila: EsperadoVista }) {
  return (
    <>
      <ul className="chips" role="list">
        {fila.etiquetas.map((e) => (
          <li key={e}>
            {esDeAtencion(e) ? <span className="chip s-med"><span aria-hidden="true">! </span>{e}</span> : <span className="chip">{e}</span>}
          </li>
        ))}
      </ul>
      <p className="calc">{fila.calculado}</p>
    </>
  );
}

function Fila({ fila }: { readonly fila: EsperadoVista }) {
  const [, fecha, valor, acciones, calculo] = T.ESPERADOS_COLUMNAS;
  /* eslint-disable jsx-a11y/no-redundant-roles, jsx-a11y/no-interactive-element-to-noninteractive-role -- A PROPÓSITO: a 480 px o menos cada fila de la tabla es una tarjeta (display:grid/block en el CSS) y varios navegadores pierden la estructura de una <table> con ese display; los roles explícitos la conservan para el lector. */
  return (
    <tr role="row">
      <th scope="row" role="rowheader">{fila.especie}</th>
      <td className="num fecha" role="cell" data-label={fecha}>{fila.fechaPago}</td>
      <td className="num valor" role="cell" data-label={valor}><Valor fila={fila} /></td>
      <td className="num acc" role="cell" data-label={acciones}><Acciones texto={fila.acciones} /></td>
      <td className="texto" role="cell" data-label={calculo}><Calculo fila={fila} /></td>
    </tr>
  );
  /* eslint-enable jsx-a11y/no-redundant-roles, jsx-a11y/no-interactive-element-to-noninteractive-role */
}

function Tabla({ filas }: { readonly filas: readonly EsperadoVista[] }) {
  /* eslint-disable jsx-a11y/no-redundant-roles, jsx-a11y/no-interactive-element-to-noninteractive-role -- A PROPÓSITO: a 480 px o menos cada fila de la tabla es una tarjeta (display:grid/block en el CSS) y varios navegadores pierden la estructura de una <table> con ese display; los roles explícitos la conservan para el lector. */
  return (
    <div className="tabla tabla-esperados" role="region" aria-label={ETIQUETA_TABLA} tabIndex={0}>
      <table className="t-esperado" role="table">
        <caption className="sr">{ETIQUETA_TABLA}</caption>
        <thead role="rowgroup">
          <tr role="row">
            {T.ESPERADOS_COLUMNAS.map((c, i) => <th key={c} scope="col" role="columnheader" className={COLUMNAS_NUMERICAS.has(i) ? "num" : undefined}>{c}</th>)}
          </tr>
        </thead>
        <tbody role="rowgroup">{filas.map((f) => <Fila key={f.clave} fila={f} />)}</tbody>
      </table>
    </div>
  );
  /* eslint-enable jsx-a11y/no-redundant-roles, jsx-a11y/no-interactive-element-to-noninteractive-role */
}

function Cuerpo({ seccion }: { readonly seccion: Extract<SeccionEsperadosVista, { tipo: "OK" }> }) {
  return (
    <>
      <p className="nota">{T.NOTA_NO_ES_CAJA}</p>
      <p className="nota">{T.NOTA_DOS_CIFRAS}</p>
      {seccion.aviso === null ? null : <p className="nota aviso">{seccion.aviso}</p>}
      {seccion.filas.length === 0 ? (
        <p className="nota">{seccion.vacio ?? T.ESPERADOS_VACIO}</p>
      ) : (
        <Detalle resumen={T.VER_DETALLE_ESPERADOS}>
          <Tabla filas={seccion.filas} />
        </Detalle>
      )}
    </>
  );
}

export function Esperados({ seccion }: { readonly seccion: SeccionEsperadosVista }) {
  return (
    <>
      <h3>{T.TITULO_SECCION}</h3>
      {seccion.tipo === "ERROR" ? <p className="nota aviso">{seccion.texto}</p> : <Cuerpo seccion={seccion} />}
    </>
  );
}
