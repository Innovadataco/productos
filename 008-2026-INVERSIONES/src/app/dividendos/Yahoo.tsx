/**
 * El historial de Yahoo en /dividendos: fuente NO oficial. Una tarjeta por evento (las más recientes) con su «Fuente no oficial», la fecha del evento
 * y sus chips (✓ lo que cuadra, «por verificar» lo demás), y el detalle con todos los eventos. Los controles marcan; no descartan nada.
 */
import { Detalle, Tabla } from "./Detalle";
import * as T from "./textos-dividendos";
import type { ChipVista, FilaYahooVista, TarjetaYahooVista, VistaDividendos } from "./tipos";

function Chips({ chips }: { readonly chips: readonly ChipVista[] }) {
  return <>{chips.map((c) => <span key={c.texto} className={c.tono === "ok" ? "chip s-ok" : "chip s-med"} data-testid={c.tono === "ok" ? "chip-ok" : "chip-verificar"}>{c.texto}</span>)}</>;
}

function TarjetaYahoo({ t }: { readonly t: TarjetaYahooVista }) {
  return (
    <div className={`tarjeta yc${t.tono === "neutro" ? "" : ` ${t.tono}`}`} data-testid="tarjeta-yahoo">
      <p className="eyebrow">{t.especie}</p>
      <p className="grande num">{t.valor}</p>
      <p className="nota">{T.FECHA_EVENTO} <span className="num">{t.fecha}</span></p>
      <span className="chip">{T.YAHOO_CHIP_FUENTE}</span>
      <Chips chips={t.chips} />
      {t.notas.map((n) => <p key={n} className="nota">{n}</p>)}
    </div>
  );
}

export function Yahoo({ vista }: { readonly vista: VistaDividendos }) {
  const { yahoo } = vista;
  const fila = (f: FilaYahooVista) => (
    <tr key={f.clave}>
      <th scope="row">{f.especie}</th><td className="num">{f.fecha}</td><td className="num">{f.valor}</td>
      <td><Chips chips={f.chips} />{f.notas.map((n) => <span key={n} className="nota"> {n}</span>)}</td>
    </tr>
  );
  return (
    <>
      <h3>{T.YAHOO_TITULO}</h3>
      {yahoo.vacio !== null ? <p className="nota">{yahoo.vacio}</p> : (
        <>
          <div className="g-yahoo" data-testid="historial-yahoo">{yahoo.tarjetas.map((t) => <TarjetaYahoo key={t.clave} t={t} />)}</div>
          {yahoo.recortadas === null ? null : <p className="nota">{yahoo.recortadas}</p>}
          <p className="nota">{T.YAHOO_NOTA}</p>
          <Detalle resumen={T.VER_DETALLE_YAHOO}>
            <Tabla etiqueta="Historial de Yahoo" columnas={T.YAHOO_COLUMNAS}>{yahoo.filas.map(fila)}</Tabla>
          </Detalle>
        </>
      )}
    </>
  );
}
