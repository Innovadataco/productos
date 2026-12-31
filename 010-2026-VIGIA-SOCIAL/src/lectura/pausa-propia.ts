/**
 * Lo propio tiene su pausa, con la misma máquina y los mismos tiempos que la común. Su falla no cuenta para la común
 * solo si en ese ciclo las menciones se leyeron bien. Lo que es de toda la cuenta (límite, créditos, permiso) sube.
 */
import { clasificar } from "@/gasto/clasificar";
import type { RepositorioEstado } from "@/gasto/ciclo";
import { recortar } from "@/gasto/freno";
import { puedeLeer, siguientePausa, type AjustesPausa, type EstadoPausa, type Evento, type MotivoPausa } from "@/gasto/pausa";
import { ErrorTurnoPerdido, type EstadoRelectura, type LoteRelectura } from "./almacen";
import type { DepsFuente } from "./leer-fuente";
import { datosDeError } from "./registro-de-error";

export interface ReglasDePausa {
  readonly pausa: AjustesPausa;
  readonly esperaCuentaMin: number;
  /** La pausa común, atada al turno. */
  readonly comun: RepositorioEstado;
}

const SIN_FALLAS = Object.freeze({ propioFallas: 0, propioHasta: null, propioMotivo: null, propioSinLeerDesde: null });

function pausaDe(e: EstadoRelectura, a: AjustesPausa, ahora: Date): EstadoPausa {
  const pausa = { fallas: e.propioFallas, hasta: e.propioHasta, motivo: e.propioMotivo };
  // Como la común: un reloj adelantado no puede dejar una espera mayor que la máxima.
  return recortar({ pausa, freno: null }, ahora, a).pausa;
}

const columnas = (p: EstadoPausa, desde: Date | null): LoteRelectura => ({
  propioFallas: p.fallas,
  propioHasta: p.hasta,
  propioMotivo: p.motivo,
  propioSinLeerDesde: desde,
});

const DE_LA_CUENTA: readonly (MotivoPausa | null)[] = ["limite", "sin_creditos", "sin_permiso"];

/** Unas menciones buenas borran las fallas de la común; de lo que traiga solo queda una espera de la cuenta vigente. */
export function trasMencionesBuenas(p: EstadoPausa, ahora: Date): EstadoPausa {
  const sigue = DE_LA_CUENTA.includes(p.motivo) && !puedeLeer(p, ahora);
  return { fallas: 0, hasta: sigue ? p.hasta : null, motivo: sigue ? p.motivo : null };
}

/** Las menciones ya se leyeron: la común queda limpia antes de llamar por lo propio, muera o no el proceso. */
async function darPorBuenasLasMenciones(d: DepsFuente, r: ReglasDePausa): Promise<void> {
  const e = await r.comun.leer();
  const pausa = siguientePausa(e.pausa, { tipo: "ciclo_bueno" }, d.ahora(), r.pausa);
  await r.comun.guardar({ pausa, freno: e.freno });
}

/**
 * Lee lo propio con su pausa. `leer` devuelve `false` si no llegó a leer (cursor tirado). Devuelve `false` si está
 * en espera o falló: entonces no se pide nada más de lo propio en este ciclo.
 */
export async function conPausaPropia(
  d: DepsFuente,
  r: ReglasDePausa,
  mencionesBien: boolean,
  leer: () => Promise<boolean>,
): Promise<boolean> {
  const previo = await d.almacen.leerRelectura();
  const antes = pausaDe(previo, r.pausa, d.ahora());
  if (!puedeLeer(antes, d.ahora())) return false;
  const anotar = (lote: LoteRelectura) => d.almacen.guardarRelectura(d.turnoId, lote);
  const comoEstaba = columnas(antes, previo.propioSinLeerDesde);
  const desde = previo.propioSinLeerDesde ?? d.ahora();
  const conFalla = (ev: Evento) => columnas(siguientePausa(antes, ev, d.ahora(), r.pausa), desde);
  if (mencionesBien) await darPorBuenasLasMenciones(d, r);
  // Antes de llamar: si el proceso muere tras pagar, la falla ya está contada.
  await anotar(conFalla({ tipo: "falla", motivo: "interno" }));
  try {
    await anotar((await leer()) ? SIN_FALLAS : comoEstaba);
    return true;
  } catch (error) {
    if (error instanceof ErrorTurnoPerdido) throw error;
    const ev = clasificar(error, { ahora: d.ahora(), esperaCuentaMin: r.esperaCuentaMin, conCursor: false });
    const soloPropia = mencionesBien && ev.tipo === "falla";
    await anotar(soloPropia ? conFalla(ev) : comoEstaba);
    if (!soloPropia) throw error;
    d.registro.error("no se pudo leer lo propio", datosDeError(error));
    return false;
  }
}

const CAUSA: Readonly<Record<MotivoPausa, string>> = {
  caida: "X no responde",
  respuesta_invalida: "X responde algo que no se puede leer",
  rechazo: "X rechaza la petición",
  interno: "hubo un fallo interno",
  limite: "X puso un límite",
  sin_creditos: "la cuenta de X no tiene créditos",
  sin_permiso: "falta el permiso de la cuenta de X",
};

export interface EstadoDeLoPropio {
  readonly enEspera: boolean;
  readonly motivo: MotivoPausa | null;
  readonly hasta: Date | null;
  /** La primera falla desde la última lectura propia buena. */
  readonly sinLeerDesde: Date | null;
  readonly mensaje: string | null;
}

/** Para la pantalla. No dice cómo van las menciones: eso lo dice la pausa común. */
export function estadoDeLoPropio(e: EstadoRelectura, a: AjustesPausa, ahora: Date): EstadoDeLoPropio {
  const pausa = pausaDe(e, a, ahora);
  const enEspera = !puedeLeer(pausa, ahora);
  const mensaje =
    enEspera && pausa.motivo !== null
      ? `Lo propio en X está en espera porque ${CAUSA[pausa.motivo]}; las menciones tienen su propio ritmo.`
      : null;
  const { motivo, hasta } = pausa;
  return Object.freeze({ enEspera, motivo, hasta, sinLeerDesde: e.propioSinLeerDesde, mensaje });
}
