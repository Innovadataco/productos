"use client";
/**
 * El formulario de un decreto de dividendo (D1): especie, tipo, fecha de anuncio, moneda (COP o USD: el dólar se guarda y se muestra sin convertir), referencia oficial y nota,
 * y de 1 a 12 cuotas (valor por acción, fecha ex y fecha de pago). Envía a POST /api/decretos lo escrito, con la versión de
 * partida de cada cuota (0 si no se ha guardado): guardar crea la versión siguiente y retira la anterior. Una cuota guardada no
 * se quita (se anula desde el historial). El valor se escribe como en la ficha («44», «1.234,5»); el servidor lo lee y valida con
 * las reglas del CSV. Con 201 recarga con «guardada»; con error, el resumen toma el foco y cada campo queda marcado. La
 * referencia y la nota son texto: nunca se pintan como enlace ni como HTML.
 */
import { useRef, useState, type FormEvent } from "react";
import { Campo, ResumenErrores, describir, useEnvio, useHidratado } from "../campos";
import { irA } from "../enviar";
import { TEXTOS_DECRETOS as T, idDeCampo, quitarCuota } from "./textos-decretos";
import { esMonedaEditable } from "./moneda-editable";
import type { CuotaEditable, DatosEdicionDecretos, MonedaEditable, TipoDecretoEditable } from "./tipos-decretos";

const MAX_CUOTAS = 12;

/** Una cuota del formulario con una clave que no cambia aunque se quite otra (el índice sí cambia). */
interface Fila extends CuotaEditable {
  readonly clave: number;
}

const idDeCuota = (n: number, campo: "valor" | "ex" | "pago"): string => `decreto-cuota-${n}-${campo}`;

/** El menor número de cuota (1 a 12) que no está en uso ni reservado por una anulada; null si ya están las 12. */
function siguienteCuota(filas: readonly Fila[], reservadas: readonly number[]): number | null {
  const usadas = new Set([...filas.map((f) => f.cuota), ...reservadas]);
  for (let n = 1; n <= MAX_CUOTAS; n += 1) if (!usadas.has(n)) return n;
  return null;
}

interface PropsFila {
  readonly fila: Fila;
  /** Por qué «Quitar» está desactivado; null si se puede quitar. */
  readonly motivo: string | null;
  /** Se llama con el campo del valor al pintarse: ahí se pone el foco que quedó pendiente. */
  readonly alPintar: (clave: number, el: HTMLInputElement | null) => void;
  readonly errorDe: (campo: string) => string | undefined;
  readonly cambiar: (clave: number, cambio: Partial<CuotaEditable>) => void;
  readonly quitar: (clave: number) => void;
}

/** Por qué una cuota no se puede quitar (null si se puede): una guardada se anula; la única que queda no se quita. */
const motivoSinQuitar = (f: Fila, cuantas: number): string | null => (f.versionBase > 0 ? T.QUITAR_GUARDADA : cuantas <= 1 ? T.QUITAR_UNICA : null);

function FilaCuota({ fila, motivo, alPintar, errorDe, cambiar, quitar }: PropsFila) {
  const n = fila.cuota;
  const celda = (campo: "valor" | "ex" | "pago", servidor: string, etiqueta: string, valor: string, alCambiar: (v: string) => void, tipo: "text" | "date") => {
    const id = idDeCuota(n, campo);
    const error = errorDe(`cuota${n}.${servidor}`);
    return (
      <td>
        <input
          id={id} type={tipo} {...(campo === "valor" ? { ref: (el: HTMLInputElement | null) => alPintar(fila.clave, el) } : {})} aria-label={`${etiqueta}, cuota ${n}`} value={valor} onChange={(e) => alCambiar(e.target.value)} autoComplete="off"
          {...(tipo === "text" ? { inputMode: "decimal" as const } : {})} {...describir(id, false, error)}
        />
        {error ? <p className="edicion-error" id={`${id}-error`}>{error}</p> : null}
      </td>
    );
  };
  const idMotivo = `decreto-quitar-${n}-motivo`;
  return (
    <tr>
      <th scope="row">{n}</th>
      {celda("valor", "valorPorAccion", T.COL_VALOR, fila.valor, (valor) => cambiar(fila.clave, { valor }), "text")}
      {celda("ex", "fechaEx", T.COL_FECHA_EX, fila.fechaEx, (fechaEx) => cambiar(fila.clave, { fechaEx }), "date")}
      {celda("pago", "fechaPago", T.COL_FECHA_PAGO, fila.fechaPago, (fechaPago) => cambiar(fila.clave, { fechaPago }), "date")}
      <td>
        <button
          type="button" className="edicion-quitar" aria-label={quitarCuota(n)} disabled={motivo !== null}
          {...(motivo === null ? {} : { title: motivo, "aria-describedby": idMotivo })} onClick={() => quitar(fila.clave)}
        >
          {T.QUITAR}
        </button>
        {motivo === null ? null : <span className="sr" id={idMotivo}>{motivo}</span>}
      </td>
    </tr>
  );
}

interface PropsTabla {
  readonly filas: readonly Fila[];
  readonly alPintar: (clave: number, el: HTMLInputElement | null) => void;
  readonly errorDe: (campo: string) => string | undefined;
  readonly cambiar: (clave: number, cambio: Partial<CuotaEditable>) => void;
  readonly quitar: (clave: number) => void;
}

function TablaCuotas({ filas, alPintar, errorDe, cambiar, quitar }: PropsTabla) {
  return (
    <div className="tabla" tabIndex={0} role="region" aria-label={T.CUOTAS_REGION}>
      <table>
        <caption className="sr">{T.CUOTAS_REGION}</caption>
        <thead>
          <tr>
            <th scope="col">{T.COL_CUOTA}</th><th scope="col">{T.COL_VALOR}</th><th scope="col">{T.COL_FECHA_EX}</th><th scope="col">{T.COL_FECHA_PAGO}</th>
            <th scope="col"><span className="sr">{T.COL_ACCION}</span></th>
          </tr>
        </thead>
        <tbody>
          {filas.map((f) => <FilaCuota key={f.clave} fila={f} motivo={motivoSinQuitar(f, filas.length)} alPintar={alPintar} errorDe={errorDe} cambiar={cambiar} quitar={quitar} />)}
        </tbody>
      </table>
    </div>
  );
}

export function FormularioDecreto({ datos }: { readonly datos: DatosEdicionDecretos }) {
  const inicial = datos.formulario;
  const [especie, setEspecie] = useState(inicial.especie);
  const [tipo, setTipo] = useState<TipoDecretoEditable>(inicial.tipo);
  const [fechaAnuncio, setFechaAnuncio] = useState(inicial.fechaAnuncio);
  const [moneda, setMoneda] = useState<MonedaEditable>(inicial.moneda);
  const [referencia, setReferencia] = useState(inicial.referencia);
  const [nota, setNota] = useState(inicial.nota);
  const [filas, setFilas] = useState<readonly Fila[]>(() => inicial.cuotas.map((c, i) => ({ ...c, clave: i })));
  const [proximaClave, setProximaClave] = useState(inicial.cuotas.length);
  const hidratado = useHidratado();
  const envio = useEnvio("/api/decretos");
  const siguiente = siguienteCuota(filas, inicial.reservadas);
  const foco = useRef<number | null>(null);
  const alPintar = (clave: number, el: HTMLInputElement | null) => {
    if (el !== null && foco.current === clave) {
      foco.current = null;
      el.focus();
    }
  };
  const cambiar = (clave: number, cambio: Partial<CuotaEditable>) => setFilas((fs) => fs.map((f) => (f.clave === clave ? { ...f, ...cambio } : f)));
  const quitar = (clave: number) => {
    const i = filas.findIndex((f) => f.clave === clave);
    foco.current = (filas[i + 1] ?? filas[i - 1])?.clave ?? null;
    setFilas((fs) => fs.filter((f) => f.clave !== clave));
  };

  function agregar() {
    if (siguiente === null) return;
    foco.current = proximaClave;
    setFilas((fs) => [...fs, { cuota: siguiente, valor: "", fechaEx: "", fechaPago: "", versionBase: 0, clave: proximaClave }]);
    setProximaClave((c) => c + 1);
  }

  async function guardar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (especie === "") return envio.fallar([{ campo: "especie", codigo: "ESPECIE_SIN_ELEGIR" }]);
    const cuerpo = {
      especie, tipo, fechaAnuncio, moneda, referencia: referencia.trim(), nota: nota.trim() === "" ? null : nota.trim(),
      cuotas: filas.map((f) => ({ cuota: f.cuota, valorPorAccion: f.valor, fechaEx: f.fechaEx, fechaPago: f.fechaPago, versionBase: f.versionBase, anulada: false, nota: null })),
    };
    await envio.enviar<{ estado?: unknown }>(cuerpo, (r) => {
      if (r.estado !== "APLICADO" && r.estado !== "SIN_CAMBIOS") return false;
      irA(`/edicion/decretos?guardada=${r.estado === "APLICADO" ? "1" : "sin-cambios"}`);
      return true;
    });
  }

  const idDe = (campo: string) => idDeCampo(campo);
  const control = (id: string, error: string | undefined, ayuda = false) => ({ id, ...describir(id, ayuda, error) });
  const guardada = !hidratado ? "" : datos.guardada === "GUARDADA" ? T.GUARDADA : datos.guardada === "SIN_CAMBIOS" ? T.SIN_CAMBIOS : "";

  return (
    <section aria-labelledby="decretos-registrar">
      <p className="eyebrow">{T.EYEBROW}</p>
      <h2 id="decretos-registrar">{T.REGISTRAR}</h2>
      <p className="decretos-guardada" role="status">{guardada}</p>
      <form className="edicion-form tarjeta" noValidate onSubmit={guardar} aria-label={T.FORMULARIO}>
        <ResumenErrores envio={envio} idDe={idDe} />
        <div className="form decretos-datos">
          <Campo id="decreto-especie" etiqueta={T.ESPECIE} error={envio.errorDe("especie")}>
            <select {...control("decreto-especie", envio.errorDe("especie"))} value={especie} disabled={inicial.existente} onChange={(e) => setEspecie(e.target.value)}>
              <option value="">{T.ELIJA_ESPECIE}</option>
              {datos.especies.map((e) => <option key={e.id} value={e.nemotecnico}>{e.nemotecnico}</option>)}
            </select>
          </Campo>
          <Campo id="decreto-tipo" etiqueta={T.TIPO} error={envio.errorDe("tipo")}>
            <select {...control("decreto-tipo", envio.errorDe("tipo"))} value={tipo} disabled={inicial.existente} onChange={(e) => setTipo(e.target.value as TipoDecretoEditable)}>
              <option value="ORDINARIO">{T.ORDINARIO}</option>
              <option value="EXTRAORDINARIO">{T.EXTRAORDINARIO}</option>
            </select>
          </Campo>
          <Campo id="decreto-fecha-anuncio" etiqueta={T.FECHA_ANUNCIO} error={envio.errorDe("fechaAnuncio")}>
            <input {...control("decreto-fecha-anuncio", envio.errorDe("fechaAnuncio"))} type="date" value={fechaAnuncio} disabled={inicial.existente} onChange={(e) => setFechaAnuncio(e.target.value)} />
          </Campo>
          <Campo id="decreto-moneda" etiqueta={T.MONEDA} ayuda={moneda === "USD" ? T.NOTA_USD : undefined} error={envio.errorDe("moneda")}>
            <select {...control("decreto-moneda", envio.errorDe("moneda"), moneda === "USD")} value={moneda} onChange={(e) => { if (esMonedaEditable(e.target.value)) setMoneda(e.target.value); }}>
              <option value="COP">COP</option>
              <option value="USD">USD</option>
            </select>
          </Campo>
          <div className="ancho">
            <Campo id="decreto-referencia" etiqueta={T.REFERENCIA} error={envio.errorDe("referencia")}>
              <input {...control("decreto-referencia", envio.errorDe("referencia"))} type="text" autoComplete="off" placeholder={T.REFERENCIA_EJEMPLO} value={referencia} onChange={(e) => setReferencia(e.target.value)} />
            </Campo>
          </div>
          <div className="ancho">
            <Campo id="decreto-nota" etiqueta={T.NOTA} error={envio.errorDe("nota")}>
              <textarea {...control("decreto-nota", envio.errorDe("nota"))} rows={2} value={nota} onChange={(e) => setNota(e.target.value)} />
            </Campo>
          </div>
        </div>
        <h3>{T.CUOTAS}</h3>
        <TablaCuotas filas={filas} alPintar={alPintar} errorDe={envio.errorDe} cambiar={cambiar} quitar={quitar} />
        <div className="acciones">
          <button type="button" className="edicion-agregar" disabled={siguiente === null} onClick={agregar}>{T.AGREGAR}</button>
          <button type="submit" className="edicion-boton principal" disabled={!hidratado} aria-disabled={envio.enviando} aria-busy={envio.enviando}>{T.GUARDAR}</button>
        </div>
        <p className="edicion-estado" role="status">{envio.enviando ? T.GUARDANDO : ""}</p>
        <p className="nota">{T.HASTA}</p>
        <div className="cuadro"><p>{T.NADA_SE_SOBRESCRIBE}</p></div>
      </form>
    </section>
  );
}
