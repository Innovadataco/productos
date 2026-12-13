/**
 * El detalle de la conciliación con la certificación de A&V, dentro de /datos-oficiales (BORRADO de /conciliacion): un
 * panel PLEGADO de solo lectura. Componente del servidor, sin estado ni JavaScript en el navegador: el historial de cortes
 * son enlaces. A la vista, cerrado, va el resumen (corte, resultado y si está al día): lo que más importa conservar.
 * «A&V» es lo que dice la certificación; «Sistema», lo que calcula Inversiones con los archivos cargados, al corte.
 * Minimalista: sin tarjetas; el color solo dice el estado (y el texto también, nunca solo el color).
 */
import { FechaDato, FechaDatoCompuesta } from "../../_comun/fecha-dato/FechaDato";
import type { Procedencia, ProcedenciaCompuesta } from "../../_comun/fecha-dato/tipos";
import { cop, fecha, n, numero } from "../../tablero/formato";
import type { DatosConciliacion } from "./datos";
import type { ConciliacionVista, CorteVista, CuentasVista, FilaEspecieVista, FilaMontoVista, PorLiquidarVista, VistaCorte } from "./tipos";
import "./panel.css";

const SIN_DATO = "—";
const TITULO = "Conciliación con A&V";

const cantidad = (s: string | null): string => (s === null ? SIN_DATO : numero(n(s)));
const cantidadConSigno = (s: string | null): string => (s === null ? SIN_DATO : `${n(s) > 0 ? "+" : ""}${numero(n(s))}`);
const monto = (s: string | null): string => (s === null ? SIN_DATO : cop(n(s)));
const montoConSigno = (s: string | null): string => (s === null ? SIN_DATO : cop(n(s), true));
const porcentaje = (s: string | null): string => (s === null ? SIN_DATO : `${n(s) > 0 ? "+" : ""}${numero(n(s), 2)} %`);

function calculadaEl(enColombia: string): string {
  const [diaIso = "", hora = ""] = enColombia.split(" ");
  return `Calculada el ${fecha(diaIso)} a las ${hora} (hora de Colombia).`;
}

const plural = (k: number, uno: string, varios: string): string => `${k} ${k === 1 ? uno : varios}`;
const textoDeCuentas = (c: CuentasVista): string =>
  [plural(c.cuadra, "cuadra", "cuadran"), plural(c.noCuadra, "no cuadra", "no cuadran"), `${c.porLiquidar} por liquidar`, plural(c.sinVerificar, "no se pudo verificar", "no se pudieron verificar")].join(" · ");

const FRESCURA_CORTA: Readonly<Record<ConciliacionVista["frescura"], string>> = {
  AL_DIA: "al día",
  DESACTUALIZADA: "desactualizada",
  NO_SE_PUDO_COMPROBAR: "sin comprobar si está al día",
};

const AVISO_FRESCURA: Readonly<Record<Exclude<ConciliacionVista["frescura"], "AL_DIA">, string>> = {
  DESACTUALIZADA: "Los datos del sistema cambiaron después de este cálculo: el resultado puede no estar al día. Hay que volver a conciliar este corte.",
  NO_SE_PUDO_COMPROBAR: "No se pudo comprobar si está al día. Se muestra lo que se calculó.",
};

/** El resumen que se ve con el panel cerrado. */
function resumenDe(datos: DatosConciliacion): string {
  switch (datos.estado) {
    case "SIN_CERTIFICACION":
      return "todavía no hay certificación cargada";
    case "CORTE_INVALIDO":
      return "no hay certificación con esa fecha de corte";
    case "CORTE": {
      const c = datos.vista.conciliacion;
      const corte = fecha(datos.vista.fechaCorte);
      return c ? `${corte} · ${c.resultado.texto} · ${FRESCURA_CORTA[c.frescura]}` : `${corte} · todavía sin conciliar`;
    }
  }
}

function Estado({ estado }: { readonly estado: FilaEspecieVista["estado"] }) {
  return <span className={`estado tono-${estado.tono}`}>{estado.texto}</span>;
}

function Porque({ frases, precios }: { readonly frases: readonly string[]; readonly precios?: FilaEspecieVista["precios"] }) {
  return (
    <td className="porque">
      {frases.map((f) => <span key={f} className="frase">{f}</span>)}
      {precios ? <span className="frase muted">Cierre del sistema {cop(n(precios.cierre))} · precio de A&amp;V {cop(n(precios.precioAv))}</span> : null}
    </td>
  );
}

/**
 * El «Valor sistema» con el dato con que se calculó (frente fecha-hora-datos): el cierre o el valor de unidad del corte,
 * cuándo lo trajo 008 y la fuente; el total, por el cierre más viejo que lo compone. Sin cifra, sin procedencia.
 */
function ValorSistema({ valor, procedencia, compuesta, etiqueta }: {
  readonly valor: string | null; readonly procedencia?: Procedencia; readonly compuesta?: ProcedenciaCompuesta | null; readonly etiqueta: string;
}) {
  return (
    <td className="num">
      {monto(valor)}
      {valor !== null && procedencia ? <FechaDato procedencia={procedencia} etiqueta={etiqueta} /> : null}
      {valor !== null && compuesta ? <FechaDatoCompuesta compuesta={compuesta} /> : null}
    </td>
  );
}

/** La procedencia de un id, solo si es propia del registro (nunca algo heredado del prototipo). */
const deId = (registro: Readonly<Record<string, Procedencia>>, id: string): Procedencia | undefined => (Object.hasOwn(registro, id) ? registro[id] : undefined);

function FilaEspecie({ f, procedencia }: { readonly f: FilaEspecieVista; readonly procedencia?: Procedencia }) {
  return (
    <tr>
      <th scope="row">{f.nemo}</th>
      <td className="num">{cantidad(f.cantidadAv)}</td>
      <td className="num">{cantidad(f.cantidadSistema)}</td>
      <td className="num">{cantidadConSigno(f.diferenciaCantidad)}</td>
      <td className="num">{monto(f.valorAv)}</td>
      <ValorSistema valor={f.valorSistema} procedencia={procedencia} etiqueta="Cierre" />
      <td className="num">{porcentaje(f.diferenciaPct)}</td>
      <td><Estado estado={f.estado} /></td>
      <Porque frases={f.porque} precios={f.precios} />
    </tr>
  );
}

interface PropsFilaMonto {
  readonly f: FilaMontoVista;
  readonly columnas: "acciones" | "montos";
  readonly procedencia?: Procedencia;
  readonly compuesta?: ProcedenciaCompuesta | null;
}

function FilaMonto({ f, columnas, procedencia, compuesta }: PropsFilaMonto) {
  const vacias = columnas === "acciones" ? <><td /><td /><td /></> : null;
  return (
    <tr>
      <th scope="row">{f.etiqueta}</th>
      {vacias}
      <td className="num">{monto(f.av)}</td>
      <ValorSistema valor={f.sistema} procedencia={procedencia} compuesta={compuesta} etiqueta="Valor de unidad" />
      {columnas === "montos" ? <td className="num">{montoConSigno(f.diferencia)}</td> : null}
      <td className="num">{porcentaje(f.diferenciaPct)}</td>
      <td><Estado estado={f.estado} /></td>
      <Porque frases={f.porque} />
    </tr>
  );
}

function TablaAcciones({ c }: { readonly c: ConciliacionVista }) {
  return (
    <>
      <h2 id="do-conc-acciones">Acciones, una por una</h2>
      <div className="tabla" role="region" aria-labelledby="do-conc-acciones" tabIndex={0}>
        <table aria-labelledby="do-conc-acciones">
          <thead>
            <tr>
              <th scope="col">Especie</th><th scope="col">Cantidad A&amp;V</th><th scope="col">Cantidad sistema</th><th scope="col">Diferencia</th>
              <th scope="col">Valor A&amp;V</th><th scope="col">Valor sistema</th><th scope="col">Diferencia %</th><th scope="col">Resultado</th><th scope="col">Por qué</th>
            </tr>
          </thead>
          <tbody>{c.especies.map((f) => <FilaEspecie key={f.id} f={f} procedencia={deId(c.procedencias.especies, f.id)} />)}</tbody>
          {c.total ? <tfoot><FilaMonto f={c.total} columnas="acciones" compuesta={c.procedencias.total} /></tfoot> : null}
        </table>
      </div>
    </>
  );
}

function TablaMontos({ c }: { readonly c: ConciliacionVista }) {
  const filas = [...c.fondos, ...(c.efectivo ? [c.efectivo] : [])];
  if (filas.length === 0) return null;
  return (
    <>
      <h2 id="do-conc-montos">Fondo y efectivo</h2>
      <div className="tabla" role="region" aria-labelledby="do-conc-montos" tabIndex={0}>
        <table aria-labelledby="do-conc-montos" className="angosta">
          <thead>
            <tr>
              <th scope="col">Concepto</th><th scope="col">A&amp;V</th><th scope="col">Sistema</th><th scope="col">Diferencia</th>
              <th scope="col">Diferencia %</th><th scope="col">Resultado</th><th scope="col">Por qué</th>
            </tr>
          </thead>
          <tbody>{filas.map((f, i) => <FilaMonto key={`${f.id}-${i}`} f={f} columnas="montos" procedencia={deId(c.procedencias.fondos, f.id)} />)}</tbody>
        </table>
      </div>
    </>
  );
}

function PorLiquidar({ filas }: { readonly filas: readonly PorLiquidarVista[] }) {
  return (
    <>
      <h2 id="do-conc-liquidar">Por liquidar al corte (T+2)</h2>
      <p className="nota">Operaciones hechas hasta el corte que se liquidan después, según las órdenes que hay hoy en el sistema.</p>
      {filas.length === 0 ? (
        <p className="nota">No hay operaciones por liquidar al corte.</p>
      ) : (
        <div className="tabla" role="region" aria-labelledby="do-conc-liquidar" tabIndex={0}>
          <table aria-labelledby="do-conc-liquidar" className="angosta">
            <thead><tr><th scope="col">Especie</th><th scope="col">Operación</th><th scope="col">Cantidad</th><th scope="col">Fecha de operación</th><th scope="col">Se liquida</th></tr></thead>
            <tbody>
              {/* Lista estática (sin JS en el navegador): el índice desempata dos órdenes partidas idénticas. */}
              {filas.map((p, i) => (
                <tr key={`${p.nemo}-${p.fechaOperacion}-${i}`}>
                  <th scope="row">{p.nemo}</th><td>{p.operacion}</td><td className="num">{cantidad(p.cantidad)}</td><td>{fecha(p.fechaOperacion)}</td><td>{fecha(p.fechaLiquidacion)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

/** El historial: cada corte cargado, con su resultado, es un enlace que vuelve a este panel. */
function Cortes({ cortes }: { readonly cortes: readonly CorteVista[] }) {
  return (
    <nav aria-labelledby="do-conc-cortes">
      <h2 id="do-conc-cortes">Otros cortes</h2>
      <ul className="cortes">
        {cortes.map((c) => (
          <li key={c.fecha}>
            <a href={`/datos-oficiales?corte=${c.fecha}#conciliacion`} aria-current={c.actual ? "page" : undefined}>{`${fecha(c.fecha)} · ${c.texto}`}</a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function Frescura({ frescura }: { readonly frescura: ConciliacionVista["frescura"] }) {
  if (frescura === "AL_DIA") return <p className="nota">Está al día con los datos que hay hoy en el sistema.</p>;
  return <p className="nota aviso" role="status">{AVISO_FRESCURA[frescura]}</p>;
}

function Corte({ vista }: { readonly vista: VistaCorte }) {
  const c = vista.conciliacion;
  if (!c) return <p>La certificación de este corte está cargada, pero todavía no se ha conciliado.</p>;
  return (
    <>
      <p className={`resumen tono-${c.resultado.tono}`}>{textoDeCuentas(c.cuentas)}</p>
      <p className="nota">{calculadaEl(c.calculadaEn)}</p>
      <Frescura frescura={c.frescura} />
      <p className="nota">A&amp;V es lo que dice la certificación. Sistema es lo que calcula Inversiones con los archivos cargados, a la fecha del corte.</p>
      {c.noReconocidos > 0 ? <p className="nota aviso">{`Hay ${plural(c.noReconocidos, "comprobación", "comprobaciones")} que esta pantalla todavía no sabe mostrar.`}</p> : null}
      <TablaAcciones c={c} />
      <TablaMontos c={c} />
    </>
  );
}

function Cuerpo({ datos }: { readonly datos: DatosConciliacion }) {
  switch (datos.estado) {
    case "SIN_CERTIFICACION":
      return <p>Cuando se cargue la certificación de Acciones &amp; Valores, aquí se verá si cuadra con el sistema.</p>;
    case "CORTE_INVALIDO":
      return <><p>Elija uno de los cortes cargados.</p><Cortes cortes={datos.cortes} /></>;
    case "CORTE":
      return <><Corte vista={datos.vista} /><PorLiquidar filas={datos.vista.porLiquidar} /><Cortes cortes={datos.cortes} /></>;
  }
}

interface PropsPanel {
  readonly datos: DatosConciliacion;
  /** Abierto al llegar con un corte elegido (`?corte=`): quien lo eligió quiere ver el detalle. */
  readonly abierto?: boolean;
}

export function PanelConciliacion({ datos, abierto = false }: PropsPanel) {
  return (
    <details className="do-conc" id="conciliacion" data-plegable="conciliacion" open={abierto ? true : undefined}>
      <summary>{`${TITULO} · ${resumenDe(datos)}`}</summary>
      <div className="do-conc-cuerpo"><Cuerpo datos={datos} /></div>
    </details>
  );
}
