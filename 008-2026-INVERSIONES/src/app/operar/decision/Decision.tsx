/**
 * La zona de decisión del dueño (frente R, D-035), D-039 fase 1: a la vista, las líneas del boceto v2 (COMPRA: «Paga» en grande, su desglose, «Para no perder»
 * y el escenario a 3 meses; VENTA: «Recibe» en grande, la ganancia real y el escenario a 3 meses); todo lo demás, en <details> cerrados: las secciones del cálculo
 * con el salto de precio, la punta y, solo si la IA dio una opinión, esa opinión (la última). Solo el dueño la recibe (D-030); `decision` en `undefined`
 * (la familia) no pinta nada y con `sinCifras` dice por qué no hay cifras. Se ve SIEMPRE, con la IA apagada o no. No hay regiones vivas. Todo es TEXTO
 * armado por el servidor con vista.ts (React escapa).
 */
import { useId, useState, type ReactNode } from "react";
import { AvisoTick } from "../AvisoTick";
import { BotonMas, TextoMas } from "../AyudaMas";
import { OpinionIa } from "./OpinionIa";
import { AYUDA_SENALES, TEXTOS_SENALES as S } from "./textos-senales";
import { TEXTOS as T } from "./textos";
import type { CifraDecision, DecisionRespuesta, FilaDecision, SeccionDecision, VistaDecision } from "./vista";
import type { VistaSenales } from "./vista-senales";

const SIN_CIFRAS = { NO_CALCULADA: T.NO_CALCULADO, OCUPADO: T.OCUPADO, PASA_DEL_TOPE: T.PASA_DEL_TOPE } as const;

/** Las filas de una sección o de la punta: «Rótulo: texto», o solo el texto si la fila no tiene rótulo. */
function Filas({ filas }: { readonly filas: readonly FilaDecision[] }) {
  return (
    <ul className="op-sim-lineas op-decision-filas" role="list">
      {filas.map((f, i) => (
        <li key={`${i}-${f.texto}`}>{f.rotulo === null ? null : <><strong>{f.rotulo}:</strong>{" "}</>}{f.texto}</li>
      ))}
    </ul>
  );
}

function Seccion({ s }: { readonly s: SeccionDecision }) {
  return (
    <section data-seccion={s.clave} className="op-decision-seccion">
      <h5>{s.titulo}</h5>
      <Filas filas={s.filas} />
    </section>
  );
}

/** La línea grande con el monto (desde «$ » hasta el final) en un span sin corte: el único corte posible queda entre el rótulo y el monto. El texto no cambia. */
function ConMonto({ texto }: { readonly texto: string }) {
  const i = texto.indexOf("$ ");
  if (i < 0) return <>{texto}</>;
  return <>{texto.slice(0, i)}<span className="op-monto">{texto.slice(i)}</span></>;
}

/**
 * Las líneas a la vista, una por renglón: la cifra de dinero grande, las demás en pequeño. `entre` (los avisos y la línea de «Sin avisos» o de sin dato, boceto del Líder) va justo antes del
 * escenario; sin escenario, al final. Todo queda dentro de `data-cifras`; `data-n` cuenta solo las cifras.
 */
function Cifras({ c, entre }: { readonly c: readonly CifraDecision[]; readonly entre?: ReactNode }) {
  const iEscenario = c.findIndex((x) => x.clave === "escenario");
  const corte = iEscenario < 0 ? c.length : iEscenario;
  const una = (x: CifraDecision) => (
    <p key={x.clave} data-cifra={x.clave} className={x.grande === true ? "op-decision-cifra op-decision-grande" : "op-decision-cifra"}>{x.grande === true ? <ConMonto texto={x.texto} /> : x.texto}</p>
  );
  return (
    <div data-cifras="" data-n={c.length} className="op-decision-cifras">
      {c.slice(0, corte).map(una)}
      {entre}
      {c.slice(corte).map(una)}
    </div>
  );
}

const CAMPO_AYUDA = "senales";
/** Sin cifras no hay secciones del cálculo ni salto de precio: el detalle trae solo las señales. */
const SIN_SECCIONES: Pick<VistaDecision, "secciones" | "tick"> = { secciones: [], tick: null };

/** La lista de señales de «Ver detalle», con su «?» (BotonMas y TextoMas) en la cabecera. La línea de un aviso lleva `data-aviso` y la clase `aviso` (rojo, el token --loss); las demás, no. */
function ListaSenales({ s }: { readonly s: VistaSenales }) {
  const [abierta, setAbierta] = useState(false);
  return (
    <section data-senales="" className="op-decision-seccion">
      <div className="op-sim-cab"><h5>{S.TITULO}</h5><BotonMas campo={CAMPO_AYUDA} etiqueta={S.TITULO} abierta={abierta} alAlternar={() => setAbierta((a) => !a)} /></div>
      <TextoMas campo={CAMPO_AYUDA} abierta={abierta}>{AYUDA_SENALES}</TextoMas>
      <ul className="op-sim-lineas op-decision-filas" role="list">
        {s.lineas.map((l) => (
          <li key={l.clave} data-senal={l.clave} data-estado={l.estado} {...(l.aviso ? { "data-aviso": "", className: "aviso" } : {})}>
            {l.palabra === undefined ? l.texto : <><strong>{l.palabra}</strong>{l.texto.slice(l.palabra.length)}</>}
            {l.informativa ? <>{" · "}<span data-informativa="">{S.INFORMATIVA}</span></> : null}
            {l.noVerificados === undefined ? null : <span data-no-verificados="" className="nota">{" "}{l.noVerificados}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Las secciones del cálculo, la lista de señales, el salto de precio (una sola vez, con el aviso del borde si cae en uno) y, al final, lo que no tiene dato con su motivo. */
function Calculo({ d, senales }: { readonly d: Pick<VistaDecision, "secciones" | "tick">; readonly senales: VistaSenales | null | undefined }) {
  return (
    <details data-plegado="calculo" className="op-decision-plegado">
      <summary>{T.VER_DETALLE}</summary>
      {senales == null ? null : <ListaSenales s={senales} />}
      {d.secciones.map((s) => <Seccion key={s.clave} s={s} />)}
      {d.tick === null ? null : <AvisoTick rotulo={d.tick.rotulo} enBorde={d.tick.enBorde} />}
      {senales == null || senales.sinDato === null ? null : <p className="nota" data-sin-dato="">{senales.sinDato}</p>}
    </details>
  );
}

/**
 * Los avisos a la vista (spec §1b): una línea cada uno, en rojo (`nota aviso`: el token --loss de tablero.css) y con su palabra en negrita al comienzo. Sin avisos, nada: el «Sin avisos» es de
 * la línea de abajo y solo sale con la tabla a la vista (GATE #3).
 */
function Avisos({ senales }: { readonly senales: VistaSenales | null | undefined }) {
  if (senales == null || senales.avisos.length === 0) return null;
  return (
    <div data-avisos="">
      {senales.avisos.map((a) => (
        <p key={a.clave} data-aviso={a.clave} className="nota aviso op-decision-cifra"><strong>{a.palabra}</strong>{a.texto.slice(a.palabra.length)}</p>
      ))}
    </div>
  );
}

/**
 * Las líneas de la vista principal bajo las cifras (avisos y «Sin avisos» o sin dato), si hay algo que decir; en la rama sin cifras, el mismo contenedor `.op-decision-cifras` que las rodea
 * en la rama con cifras (un solo espacio entre líneas, nada anidado). Dentro de las cifras, `Cifras` ya es ese contenedor: allí se usan `Avisos` y `SinDatoPrincipal` sueltos.
 */
function LineasSueltas({ senales }: { readonly senales: VistaSenales | null | undefined }) {
  const hay = senales !== undefined && (senales === null || senales.avisos.length > 0 || senales.principal !== null);
  return hay ? <div className="op-decision-cifras"><Avisos senales={senales} /><SinDatoPrincipal senales={senales} /></div> : null;
}

/**
 * La línea de la vista principal: lo que no tiene dato (D3), solo nombres; con las señales degradadas (D9), esa misma línea única; con la tabla a la vista y ningún aviso, «Sin avisos»
 * (y, en la misma línea, lo sin dato). `data-sin-avisos` marca lo primero; `data-sin-dato-principal`, que la línea habla de lo sin dato.
 */
function SinDatoPrincipal({ senales }: { readonly senales: VistaSenales | null | undefined }) {
  const texto = senales === undefined ? null : senales === null ? S.DEGRADADAS : senales.principal;
  if (texto === null) return null;
  const marcas = { ...(senales != null && senales.sinAvisos ? { "data-sin-avisos": "" } : {}), ...(senales == null || senales.sinDato !== null ? { "data-sin-dato-principal": "" } : {}) };
  return <p className="nota op-decision-cifra" {...marcas}>{texto}</p>;
}

/**
 * `opinionIa`: hoy NADIE la pasa; la activará el armador de la opinión de la IA (R-IA3, hoy parado). Sin opinión no se pinta nada (ni plegada); no se quita la prop.
 */
export function Decision({ decision, senales, opinionIa }: { readonly decision: DecisionRespuesta | undefined; readonly senales?: VistaSenales | null; readonly opinionIa?: string | null }) {
  const id = useId();
  if (decision === undefined) return null;
  return (
    <section data-decision="" className="op-decision" aria-labelledby={id}>
      <h4 id={id} className="sr">{T.TITULO_CIFRAS}</h4>
      {"sinCifras" in decision ? (
        <>
          <p className="nota" data-sin-cifras={decision.sinCifras}>{SIN_CIFRAS[decision.sinCifras]}</p>
          {/* Sin cifras de la orden, las señales del dueño igual se ven (react #1): la línea «Sin dato» y el detalle con su lista. */}
          <LineasSueltas senales={senales} />
          {senales == null ? null : <Calculo d={SIN_SECCIONES} senales={senales} />}
        </>
      ) : (
        <>
          <Cifras c={decision.cifras} entre={<><Avisos senales={senales} /><SinDatoPrincipal senales={senales} /></>} />
          <Calculo d={decision} senales={senales} />
          <OpinionIa opinion={opinionIa} />
        </>
      )}
    </section>
  );
}
