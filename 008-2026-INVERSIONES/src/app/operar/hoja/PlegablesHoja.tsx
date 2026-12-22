/**
 * Los cuatro plegados con tablas de la hoja de vida (H10): Historial (con los eventos dentro y el desglose del resultado total), Dividendos,
 * Comportamiento y riesgo, y Su plan. Son de servidor y solo pintan lo que armó vista-plegables.ts; todo va como TEXTO de React (la nota de un
 * decreto, la referencia, el detalle de una regla): ninguno interpreta HTML. Cerrados por omisión, con `<details>`: funcionan sin JavaScript.
 */
import type { ReactNode } from "react";
import {
  COLUMNAS_HISTORIAL, COLUMNAS_RANGOS, COLUMNAS_RIESGO, NOTA_DECISIONES, PLEGADOS, SIN_DECISIONES,
} from "./textos";
import { claseDeTono } from "./tono";
import type { VistaComportamiento, VistaDividendos, VistaHistorial, VistaPlan } from "./tipos-vista";

function Plegable({ id, titulo, resumen, children }: { readonly id: string; readonly titulo: string; readonly resumen?: string; readonly children: ReactNode }) {
  return (
    <details className="hoja-plegable" data-plegable={id}>
      <summary><span>{titulo}</span>{resumen === undefined ? null : <span className="hoja-resumen"> · {resumen}</span>}</summary>
      {children}
    </details>
  );
}

function Tabla({ titulo, columnas, children }: { readonly titulo: string; readonly columnas: readonly string[]; readonly children: ReactNode }) {
  return (
    <div className="hoja-tabla" tabIndex={0} role="region" aria-label={titulo}>
      <table>
        <caption>{titulo}</caption>
        <thead><tr>{columnas.map((c) => <th key={c} scope="col">{c}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function HistorialHoja({ h }: { readonly h: VistaHistorial }) {
  if (h.tipo === "VACIO") return <Plegable id="historial" titulo={PLEGADOS.historial}><p className="nota" data-vacio="">{h.texto}</p></Plegable>;
  return (
    <Plegable id="historial" titulo={PLEGADOS.historial} resumen={h.resumen}>
      {h.desglose.length === 0 ? null : (
        <dl className="hoja-desglose">
          {h.desglose.map((d) => <div key={d.rotulo}><dt>{d.rotulo}</dt>{" "}<dd className={claseDeTono(d.tono)}>{d.valor}</dd></div>)}
        </dl>
      )}
      <Tabla titulo="Lo más reciente arriba" columnas={COLUMNAS_HISTORIAL}>
        {h.filas.map((f) => (
          <tr key={f.clave}>
            <td>{f.fecha}</td>
            <td>{f.tipo}{f.detalle === null ? null : <><br /><small className="muted">{f.detalle}</small></>}</td>
            <td>{f.cantidad}</td><td>{f.precio}</td><td>{f.comision}</td><td className={claseDeTono(f.tono)}>{f.resultado}</td>
          </tr>
        ))}
      </Tabla>
      {h.omitidas === null ? null : <p className="nota" data-omitidas="">{h.omitidas}</p>}
      <p className="nota">{h.totales}</p>
    </Plegable>
  );
}

export function DividendosHoja({ d }: { readonly d: VistaDividendos }) {
  if (d.tipo === "VACIO") return <Plegable id="dividendos" titulo={PLEGADOS.dividendos}><p className="nota" data-vacio="">{d.texto}</p></Plegable>;
  return (
    <Plegable id="dividendos" titulo={PLEGADOS.dividendos} resumen={d.resumen}>
      {d.proximos.map((p) => (
        <div className="hoja-decreto" key={p.clave} data-decreto={p.clave}>
          <p className="hoja-et">{p.clase}</p>
          <dl className="hoja-desglose">
            <div><dt>Decreto</dt>{" "}<dd>{p.valor}</dd></div>
            <div><dt>Fecha ex</dt>{" "}<dd>{p.ex}</dd></div>
            <div><dt>Pago</dt>{" "}<dd>{p.pago}</dd></div>
            {p.estimado === null ? null : <div><dt>Estimado</dt>{" "}<dd>{p.estimado}</dd></div>}
          </dl>
          <p className="nota">Fuente: <b>{p.fuente}</b>{" · "}
            {p.referencia.tipo === "ENLACE"
              ? <a href={p.referencia.href} rel="noopener noreferrer" referrerPolicy="no-referrer" target="_blank">referencia oficial<span className="sr"> del decreto ({p.clase}), fecha ex {p.ex} (se abre en otra pestaña)</span></a>
              : <span>{p.referencia.texto}</span>}
          </p>
          {p.nota === null ? null : <p className="nota hoja-decreto-nota" data-nota="">{p.nota}</p>}
          {p.chips.length === 0 ? null : <p className="nota">{p.chips.map((c) => <span className="hoja-chip" key={c.texto}>{c.texto}</span>)}</p>}
          {p.notas.map((n) => <p className="nota" key={n}>{n}</p>)}
        </div>
      ))}
      {d.proximos.length === 0 ? <p className="nota">No hay decretos por venir.</p> : null}
      {d.pagados.length === 0 ? null : (
        <Tabla titulo="Pagado por año (neto)" columnas={["Año", "Pagos", "Neto"]}>
          {d.pagados.map((a) => <tr key={a.anio}><td>{a.anio}</td><td>{a.pagos}</td><td>{a.neto}</td></tr>)}
        </Tabla>
      )}
      {d.ultimos12 === null ? null : <p className="nota">{d.ultimos12}</p>}
    </Plegable>
  );
}

export function ComportamientoHoja({ c }: { readonly c: VistaComportamiento }) {
  return (
    <Plegable id="comportamiento" titulo={PLEGADOS.comportamiento} resumen={c.resumen}>
      <Tabla titulo={`Comportamiento por rango (${c.rotuloVolatilidad})`} columnas={COLUMNAS_RANGOS}>
        {c.rangos.map((r) => r.estado === "TEXTO" ? (
          <tr key={r.rango}><td>{r.rango}</td><td colSpan={5}>{r.texto}</td><td>{r.ruedas}</td></tr>
        ) : (
          <tr key={r.rango}><td>{r.rango}</td><td className={claseDeTono(r.tono)}>{r.variacion}</td><td>{r.maximo}</td><td>{r.minimo}</td><td>{r.volatilidad}</td><td>{r.caida}</td><td>{r.ruedas}</td></tr>
        ))}
      </Tabla>
      {c.aviso === null ? null : <p className="nota">{c.aviso}</p>}
      <p className="nota">{c.nota}</p>
      {c.riesgo.tipo === "TEXTO" ? <p className="nota" data-riesgo-texto="">{c.riesgo.texto}</p> : (
        <>
          <Tabla titulo="Riesgo de la acción en el portafolio" columnas={COLUMNAS_RIESGO}>
            <tr><td>{c.riesgo.peso}</td>{c.riesgo.ventanas.map((v, i) => <td key={COLUMNAS_RIESGO[i + 1]}>{v}</td>)}<td>{c.riesgo.volatilidad}</td><td>{c.riesgo.caida}</td><td>{c.riesgo.dividendo}</td><td>{c.riesgo.contribucion}</td></tr>
          </Tabla>
          <p className="nota">La volatilidad de esta fila es la {c.riesgo.rotuloVolatilidad}.</p>
        </>
      )}
    </Plegable>
  );
}

export function PlanHoja({ p }: { readonly p: VistaPlan }) {
  if (p.vacio !== null) return <Plegable id="plan" titulo={PLEGADOS.plan}><p className="nota" data-vacio="">{p.vacio}</p></Plegable>;
  return (
    <Plegable id="plan" titulo={PLEGADOS.plan} resumen={p.resumen}>
      {p.vigente === null ? <p className="nota">Hoy no rige ninguna regla de esta acción.</p> : (
        <>
          <p className="hoja-et">Vigente · {p.vigente.titulo}{p.vigente.desde === null ? "" : ` · desde ${p.vigente.desde}`}</p>
          <ul className="hoja-lista">{p.vigente.reglas.map((r) => <li key={r}>{r}</li>)}</ul>
        </>
      )}
      {p.cambios.length === 0 ? null : (
        <>
          <p className="hoja-et">Cómo cambió</p>
          {p.cambios.map((c) => (
            <div key={c.titulo}>
              <p className="hoja-sub">{c.titulo}</p>
              <p className="nota">{c.motivo}</p>
              <ul className="hoja-lista">{c.lineas.map((l) => <li key={`${l.marca}-${l.texto}`}><span className="hoja-chip">{l.marca}</span>{" "}{l.texto}</li>)}</ul>
              {c.iguales === null ? null : <p className="nota">{c.iguales}</p>}
            </div>
          ))}
        </>
      )}
      <p className="hoja-et">Decisiones y su resultado</p>
      {p.decisiones.length === 0 ? <p className="nota" data-vacio="">{SIN_DECISIONES}</p> : (
        <>
          <Tabla titulo="Decisiones de la acción" columnas={["Fecha", "Decisión", "A 30 días", "A 90 días"]}>
            {p.decisiones.map((d) => <tr key={d.clave}><td>{d.fecha}</td><td>{d.accion}</td><td className={claseDeTono(d.tono30)}>{d.d30}</td><td className={claseDeTono(d.tono90)}>{d.d90}</td></tr>)}
          </Tabla>
          <p className="nota">{NOTA_DECISIONES}</p>
        </>
      )}
      {p.decisionesCortadas === null ? null : <p className="nota">{p.decisionesCortadas}</p>}
    </Plegable>
  );
}
