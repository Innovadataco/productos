/**
 * El historial de versiones de los decretos (D1): una fila por versión, con su estado (Vigente, «Reemplazada el …» o Anulada),
 * el valor, la fecha ex, cuándo se registró, «Por» y la nota. Todo es texto: la nota y la referencia nunca se vuelven enlace ni
 * HTML. «Editar» (solo en la versión vigente) abre el decreto en el formulario para guardar su versión siguiente. Debajo, la
 * anulación de una cuota vigente (AnularCuota, de cliente).
 */
import { AnularCuota } from "./AnularCuota";
import { TEXTOS_DECRETOS as T, reemplazadaEl } from "./textos-decretos";
import type { DatosEdicionDecretos, VersionVista } from "./tipos-decretos";

const CLASE_CHIP: Readonly<Record<VersionVista["estado"], string>> = { VIGENTE: "chip ok", REEMPLAZADA: "chip", ANULADA: "chip aviso" };

function textoDelChip(v: VersionVista): string {
  if (v.estado === "VIGENTE") return T.VIGENTE;
  if (v.estado === "ANULADA") return T.ANULADA;
  return reemplazadaEl(v.reemplazadaEl ?? T.SIN_DATO);
}

function FilaVersion({ v }: { readonly v: VersionVista }) {
  return (
    <tr>
      <th scope="row">
        {v.etiqueta}
        {v.cargar === null ? null : <>{" "}<a href={`/edicion/decretos?cargar=${encodeURIComponent(v.cargar)}`}>{T.EDITAR}</a></>}
      </th>
      <td><span className={CLASE_CHIP[v.estado]}>{textoDelChip(v)}</span></td>
      <td className="num">{v.valor}</td>
      <td className="num">{v.fechaEx}</td>
      <td className="num">{v.registrada}</td>
      <td>{v.por}</td>
      <td>{v.nota ?? T.SIN_DATO}</td>
    </tr>
  );
}

export function Historial({ datos }: { readonly datos: DatosEdicionDecretos }) {
  return (
    <section aria-labelledby="decretos-historial">
      <h3 id="decretos-historial">{T.HISTORIAL}</h3>
      {datos.historial.length === 0 ? (
        <p className="nota">{T.SIN_HISTORIAL}</p>
      ) : (
        <div className="tabla" tabIndex={0} role="region" aria-label={T.HISTORIAL_REGION}>
          <table>
            <caption className="sr">{T.HISTORIAL_REGION}</caption>
            <thead>
              <tr>
                {[T.COL_VERSION, T.COL_ESTADO, T.COL_VALOR_VERSION, T.COL_FECHA_EX, T.COL_REGISTRADA, T.COL_POR, T.COL_NOTA].map((c) => <th key={c} scope="col">{c}</th>)}
              </tr>
            </thead>
            <tbody>{datos.historial.map((v) => <FilaVersion key={v.id} v={v} />)}</tbody>
          </table>
        </div>
      )}
      <AnularCuota datos={datos} />
    </section>
  );
}
