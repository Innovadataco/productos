/**
 * La hoja de vida de la acción en /operar (H10), solo para el dueño y ANTES del simulador. Minimalista (orden de Jelk): a la vista, sin abrir nada, una
 * línea (acción · precio · hora · variación), dos cifras (resultado total y costo promedio), la gráfica, tres renglones de una línea y el botón
 * «Simular operación»; los seis plegados, cerrados y en su orden: historial, dividendos, comportamiento y riesgo, su plan, proyección y lo que la IA dijo antes.
 * Es de servidor y solo pinta la vista ya armada (`armarVistaHoja`): el selector es un formulario GET (`?especie=`) que funciona sin JavaScript y NO es el del
 * simulador; el botón lleva al simulador con la acción precargada (`?simular=`). Cada estado dice lo suyo: sin elegir, no encontrada, error con salida,
 * sin posición y datos insuficientes. El color solo con significado; todo texto va como texto de React. Informa; no recomienda comprar ni vender.
 */
import { CostoDosCifras } from "@/app/_comun/CostoDosCifras";
import { esIdDeInstrumento } from "@/operar/hoja/id";
import type { EspecieSimulable } from "../tipos-simulador";
import { GraficaHoja } from "./GraficaHoja";
import { ComportamientoHoja, DividendosHoja, HistorialHoja, PlanHoja } from "./PlegablesHoja";
import { ProyeccionHoja } from "./ProyeccionHoja";
import { RecomendacionesHoja } from "./RecomendacionesHoja";
import { enlaceDeReintento } from "./reintento";
import {
  BOTON_SIMULAR, BOTON_VER, DATO_VIEJO, ERROR_DE_CARGA, ETIQUETA_SELECTOR, GUIA_SIN_ELEGIR, NO_ENCONTRADA, OPCION_VACIA, REINTENTAR, ROTULOS, SENTIDO, SIN_ESPECIES, TITULO_HOJA, VOLVER,
} from "./textos";
import { conTono } from "./tono";
import type { CifraVista, EstadoHoja, VistaHoja } from "./tipos-vista";
import "./hoja.css";

const enlace = (parametros: string): string => `/operar?${parametros}`;

interface OpcionHoja { readonly id: string; readonly nemo: string }

/**
 * El selector de la hoja dice la verdad: si la hoja que se pinta es de una especie que NO está en la lista del simulador (sin cantidad, sin cierres,
 * incompleta), se agrega su opción, elegida; sin hoja, empieza en «Elija una acción» (vacía, deshabilitada y requerida: «Ver» no envía vacío), y solo
 * queda elegida otra si es una de la lista (un error de carga de esa especie deja reintentar).
 */
function Selector({ especies, elegida, propia }: { readonly especies: readonly EspecieSimulable[]; readonly elegida: string | null; readonly propia: OpcionHoja | null }) {
  if (especies.length === 0) return <p className="nota">{SIN_ESPECIES}</p>;
  const opciones: readonly OpcionHoja[] = especies.map((e) => ({ id: e.id, nemo: e.nemotecnico }));
  const todas = propia === null || opciones.some((o) => o.id === propia.id) ? opciones : [...opciones, propia];
  const sinHoja = propia === null;
  const valor = sinHoja ? (elegida !== null && opciones.some((o) => o.id === elegida) ? elegida : "") : propia.id;
  return (
    <form className="hoja-selector" method="get" action="/operar#hoja" data-selector-hoja="">
      <label htmlFor="hoja-especie">{ETIQUETA_SELECTOR}</label>
      <select id="hoja-especie" name="especie" defaultValue={valor} required={sinHoja}>
        {sinHoja ? <option value="" disabled>{OPCION_VACIA}</option> : null}
        {todas.map((o) => <option key={o.id} value={o.id}>{o.nemo}</option>)}
      </select>
      <button type="submit" className="hoja-ver">{BOTON_VER}</button>
    </form>
  );
}

function Cifra({ id, rotulo, c }: { readonly id: string; readonly rotulo: string; readonly c: CifraVista }) {
  return (
    <div data-cifra={id}>
      <dt className="hoja-et">{rotulo}</dt>
      <dd className={c.valor === null ? "hoja-cifra hoja-sin" : conTono(c.dos === undefined ? "hoja-cifra" : "hoja-cifra hoja-cifra-dos", c.tono)}>{c.dos === undefined ? (c.valor ?? "—") : <CostoDosCifras sin={c.dos.sin} con={c.dos.con} />}</dd>
      {c.nota === "" ? null : <dd className="nota">{c.nota}</dd>}
    </div>
  );
}

function Linea({ v }: { readonly v: VistaHoja }) {
  const l = v.linea;
  return (
    <p className="hoja-linea" data-linea="">
      <b className="hoja-nombre">{v.nemo}</b>
      {l.precio === null ? null : <>{" "}<span className="hoja-precio" data-cifra="precio">{l.precio}</span></>}
      {l.cuando === null ? null : <>{" "}<span className="hoja-cuando">{l.cuando}{l.viejo ? ` · ${DATO_VIEJO}` : ""}</span></>}
      {l.variacion === null ? null : (
        <>{" "}<span className={conTono("hoja-variacion", l.variacion.tono)} data-variacion="" data-cifra="variacion"><span className="sr">{SENTIDO[l.variacion.tono]}</span>{" "}{l.variacion.texto}</span>{" "}<span className="hoja-cuando">{l.variacion.contra}</span></>
      )}
    </p>
  );
}

function Renglones({ v }: { readonly v: VistaHoja }) {
  const { dividendo, plan, proyeccion } = v.renglones;
  return (
    <ul className="hoja-renglones" role="list">
      <li data-renglon="dividendo"><span className="hoja-ren-rotulo">{dividendo.rotulo}:</span>{" "}<span>{dividendo.texto}</span></li>
      <li data-renglon="plan"><span className="hoja-ren-rotulo">{plan.rotulo}:</span>{" "}<span>{plan.texto}</span></li>
      <li data-renglon="proyeccion">
        <span className="hoja-ren-rotulo">{proyeccion.rotulo}:</span>{" "}
        {proyeccion.mediana === null ? <span>{proyeccion.texto}</span> : (
          <><strong className="hoja-ren-mediana" data-cifra="proyeccion">{proyeccion.mediana}</strong>{" "}<span className="hoja-ren-rango">({proyeccion.rango})</span></>
        )}
      </li>
    </ul>
  );
}

function Plegados({ v }: { readonly v: VistaHoja }) {
  return (
    <div className="hoja-plegados">
      <HistorialHoja h={v.historial} />
      <DividendosHoja d={v.dividendos} />
      <ComportamientoHoja c={v.comportamiento} />
      <PlanHoja p={v.plan} />
      {v.proyeccion.tipo === "RECHAZADA" ? (
        <details className="hoja-plegable" data-plegable="proyeccion"><summary>Proyección</summary><p className="nota" data-rechazada="">{v.proyeccion.texto}</p></details>
      ) : <ProyeccionHoja seccion={v.proyeccion} />}
      <RecomendacionesHoja seccion={v.iaPrevia} />
    </div>
  );
}

function Cuerpo({ v }: { readonly v: VistaHoja }) {
  const estado = v.estado === "SIN_POSICION" ? "sin-posicion" : "datos-insuficientes";
  return (
    <div className="hoja-cuerpo" data-hoja={v.id}>
      <Linea v={v} />
      {v.aviso === null ? null : <p className="hoja-aviso" role="note" data-estado={estado}>{v.aviso}</p>}
      <dl className="hoja-cifras">
        <Cifra id="resultado" rotulo={ROTULOS.resultado} c={v.cifras.resultado} />
        <Cifra id="costo" rotulo={ROTULOS.costo} c={v.cifras.costo} />
      </dl>
      <div className="hoja-grafica"><GraficaHoja {...v.grafica} /></div>
      <Renglones v={v} />
      <p><a className="hoja-simular" data-simular="" href={enlace(`especie=${encodeURIComponent(v.id)}&simular=${encodeURIComponent(v.id)}#simulador`)}>{BOTON_SIMULAR}</a></p>
      <Plegados v={v} />
    </div>
  );
}

/** «Reintentar» sube `?reintento=` y lleva el ancla: la URL cambia (recarga de verdad; a la misma URL con ancla solo se desplazaba) y la hoja queda a la vista. */
function ErrorHoja({ codigo, elegida, reintento }: { readonly codigo: "ESPECIE_NO_ENCONTRADA" | "LECTURA_FALLIDA" | "CALCULO_FALLIDO"; readonly elegida: string | null; readonly reintento: number }) {
  if (codigo === "ESPECIE_NO_ENCONTRADA") return <p className="nota" role="note" data-estado="no-encontrada">{NO_ENCONTRADA}</p>;
  return (
    <div className="hoja-error" role="alert" data-estado="error">
      <p>{ERROR_DE_CARGA}</p>
      <p>
        {elegida === null ? null : <><a className="hoja-salida" data-reintentar="" href={enlaceDeReintento(elegida, reintento)}>{REINTENTAR}</a>{" · "}</>}
        <a className="hoja-salida" data-salida="" href="/operar">{VOLVER}</a>
      </p>
    </div>
  );
}

export function HojaDeVida({ estado, especies, elegida, reintento = 0 }: { readonly estado: EstadoHoja; readonly especies: readonly EspecieSimulable[]; readonly elegida: string | null; readonly reintento?: number }) {
  // El id de la URL solo llega a un enlace si tiene la forma de un id; el formulario, además, solo ofrece las especies de la lista.
  const paraReintentar = elegida !== null && esIdDeInstrumento(elegida) ? elegida : null;
  const marcada = estado.tipo === "OK" ? estado.vista.id : paraReintentar;
  return (
    <section className="bloque hoja" id="hoja" aria-labelledby="t-hoja">
      <div className="cabeza"><div><div className="eyebrow">Su acción</div><h2 id="t-hoja">{TITULO_HOJA}</h2></div></div>
      <Selector especies={especies} elegida={marcada} propia={estado.tipo === "OK" ? { id: estado.vista.id, nemo: estado.vista.nemo } : null} />
      {estado.tipo === "SIN_ELEGIR" ? <p className="nota" data-estado="sin-elegir">{GUIA_SIN_ELEGIR}</p> : null}
      {estado.tipo === "ERROR" ? <ErrorHoja codigo={estado.codigo} elegida={paraReintentar} reintento={reintento} /> : null}
      {estado.tipo === "OK" ? <Cuerpo v={estado.vista} /> : null}
    </section>
  );
}
