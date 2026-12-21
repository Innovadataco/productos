/**
 * El plegable «Dividendos de la empresa» de la hoja de vida (HOJA-DP), puro. Arriba, los decretos por venir: los próximos (ex desde
 * hoy) y los pagos pendientes (ex pasada, pago desde hoy), cada uno con su fecha ex, su fecha de pago, su valor, su fuente (SFC,
 * BVC o EMISOR, de su referencia oficial), la nota que se cargó en D1 (si la tiene) y los chips «por verificar» de D2. Debajo, lo pagado por año. Nada se calcula aquí:
 * - lo pagado es `pagadoNeto` (src/dividendos/pagado.ts), el de D2: los últimos 12 meses son lo que el panel da para la especie, y
 *   cada año es la misma función sobre los pagos de ese año (la fracción de una escisión no es un dividendo y no cuenta);
 * - los chips salen de `controlar` y `eventosVigentes` (src/dividendos/controles.ts) sobre las filas de ESTA especie y se pintan
 *   con `deHallazgo` de /dividendos (los textos de textos-dividendos.ts): lo que D2 diría del evento de Yahoo cercano a la ex;
 * - los próximos y pendientes llegan de `proximosEnFoto` y `pagosPendientesEnFoto` con su `instrumentoId`;
 * - DIV-USD: los decretos en USD (`proximosUsd`, `pagosPendientesUsd`) van en la misma lista, cada uno con su moneda, en dólares y SIN convertir: su
 *   bruto no se suma a nada en pesos (`brutoEstimado` null; el bruto en dólares va en `brutoEstimadoUsd`), no llevan chips de Yahoo (que es en
 *   pesos) y lo pagado, los últimos 12 meses y los chips de los de pesos son los mismos con y sin ellos.
 * Una diferencia a propósito: el chip «Sin pago de Trii» no se pone a un decreto cuyo pago todavía no llega (fecha de pago ≥ hoy):
 * avisar que falta algo que aún no le toca sería falso. Informa lo decretado y lo cobrado; no recomienda nada.
 */
import { referenciaOficial, type ReferenciaPintada } from "../../app/datos-oficiales/fuentes";
import { deHallazgo } from "../../app/dividendos/serializar";
import type { ChipVista } from "../../app/dividendos/tipos";
import type { Proximo, ProximoEnUsd } from "../../datos-oficiales/decretos/proximos";
import { controlar, eventosVigentes, VENTANA_DECRETO_DIAS, type EventoControlado } from "../../dividendos/controles";
import { diaAFecha, diasEntreDias, fechaADia } from "../../dividendos/fechas";
import { pagadoNeto } from "../../dividendos/pagado";
import { TIPO_FRACCION_ESCISION, type PagoCobrado } from "../../dividendos/tipos";
import type { AccionEntrada } from "../../proyecciones/tipos";
import type { DatosEspecie, DecretoProximo, DividendosEspecie, FuenteDecreto, PagadoAnio, Seccion } from "./tipos";

const MESES_DEL_ANIO = 12;
const FIN_DE_ANIO_MES = 11;
const FIN_DE_ANIO_DIA = 31;

const porId = (a: { readonly id: string }, b: { readonly id: string }): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Quién respalda la referencia: la dice `referenciaOficial` (que decide con `referenciaAceptada`); aquí no se compara ningún host. El radicado es de la SFC. */
function fuenteDe(r: ReferenciaPintada): FuenteDecreto {
  if (r.tipo === "RADICADO") return "SFC";
  return r.tipo === "ENLACE" ? r.fuente : null;
}

/** El evento de Yahoo más cercano a la fecha ex del decreto, a ±VENTANA_DECRETO_DIAS (el mismo cruce de D2); el más viejo si empatan. */
function eventoCercano(fechaEx: Date, controlados: readonly EventoControlado[]): EventoControlado | undefined {
  const ex = fechaADia(fechaEx);
  return controlados
    .map((c) => ({ c, d: Math.abs(diasEntreDias(c.evento.dia, ex)) }))
    .filter((x) => x.d <= VENTANA_DECRETO_DIAS)
    .sort((a, b) => a.d - b.d || a.c.evento.instante.getTime() - b.c.evento.instante.getTime())[0]?.c;
}

function chipsDe(p: Proximo, hoy: Date, controlados: readonly EventoControlado[]): { readonly chips: ChipVista[]; readonly notas: string[] } {
  const evento = eventoCercano(p.fechaEx, controlados);
  const pagoLlega = p.fechaPago.getTime() >= hoy.getTime();
  const piezas = (evento?.hallazgos ?? []).filter((h) => !(pagoLlega && h.codigo === "SIN_COBRO")).map(deHallazgo);
  return { chips: piezas.map((x) => x.chip), notas: piezas.flatMap((x) => (x.nota === undefined ? [] : [x.nota])) };
}

/** La nota del decreto, recortada; vacía es «sin nota» (null). */
const notaDe = (texto: string | null | undefined): string | null => {
  const t = texto?.trim() ?? "";
  return t === "" ? null : t;
};

function aDecreto(p: Proximo, dominioEmisor: string | null, clase: DecretoProximo["clase"], hoy: Date, controlados: readonly EventoControlado[], notasDeDecretos: ReadonlyMap<string, string | null>): DecretoProximo {
  const referencia = referenciaOficial(p.referenciaOficial, dominioEmisor);
  return {
    id: p.id, clase, tipo: p.tipo, cuota: p.cuota, moneda: "COP", valorPorAccion: p.valorPorAccion, fechaEx: p.fechaEx, fechaPago: p.fechaPago, tenencia: p.tenencia,
    brutoEstimado: p.tenencia > 0n ? p.brutoEstimado : null, brutoEstimadoUsd: null, fuente: fuenteDe(referencia), referencia, version: p.version, nota: notaDe(notasDeDecretos.get(p.id)),
    ...chipsDe(p, hoy, controlados),
  };
}

/** Un decreto en USD: su valor y su bruto, en dólares y sin convertir; ni chips (Yahoo es en pesos) ni bruto en pesos. */
function aDecretoUsd(p: ProximoEnUsd, dominioEmisor: string | null, clase: DecretoProximo["clase"]): DecretoProximo {
  const referencia = referenciaOficial(p.referenciaOficial, dominioEmisor);
  return {
    id: p.id, clase, tipo: p.tipo, cuota: p.cuota, moneda: "USD", valorPorAccionUsd: p.valorPorAccionUsd, fechaEx: p.fechaEx, fechaPago: p.fechaPago, tenencia: p.tenencia,
    brutoEstimado: null, brutoEstimadoUsd: p.tenencia > 0n ? p.brutoEstimadoUsd : null, fuente: fuenteDe(referencia), referencia, version: p.version, nota: null, chips: [], notas: [],
  };
}

function pagadoDelAnio(pagos: readonly PagoCobrado[], anio: number, hoy: Date): PagadoAnio | null {
  const delAnio = pagos.filter((p) => p.fechaPago.getUTCFullYear() === anio && p.fechaPago.getTime() <= hoy.getTime());
  const finDeAnio = new Date(Date.UTC(anio, FIN_DE_ANIO_MES, FIN_DE_ANIO_DIA));
  // La ventana de `pagadoNeto` (hasta − 12 meses, hasta] es exactamente el año calendario, o hasta hoy en el año en curso.
  const e = pagadoNeto(delAnio, finDeAnio.getTime() < hoy.getTime() ? finDeAnio : hoy, MESES_DEL_ANIO).porEspecie[0];
  if (e === undefined) return null;
  return {
    anio, pagos: e.pagos, neto: e.neto, ultimoPago: e.ultimoPago === null ? null : diaAFecha(e.ultimoPago),
    detalle: delAnio.filter((p) => p.tipo !== TIPO_FRACCION_ESCISION).sort((a, b) => b.fechaPago.getTime() - a.fechaPago.getTime()).map((p) => ({ fechaPago: p.fechaPago, neto: p.montoNeto })),
  };
}

export function armarDividendos(d: DatosEspecie): Seccion<DividendosEspecie> {
  const id = d.instrumento.id;
  // El dominio es el de ESTA especie (los próximos y pendientes que siguen se filtran por su id), nunca el de otra.
  const dominioEmisor = d.instrumento.dominioEmisor;
  const pagos: PagoCobrado[] = d.dividendos.map((x) => ({ instrumentoId: id, tipo: x.tipo, fechaPago: x.fechaPago, montoNeto: x.montoNeto }));
  const accion = d.entradas.posiciones.find((p): p is AccionEntrada => p.tipo === "ACCION" && p.instrumentoId === id);
  const decretos = d.decretos.filter((x) => x.instrumentoId === id);
  const controlados = controlar({
    eventos: eventosVigentes(d.yahoo.filter((y) => y.instrumentoId === id)), cobrados: pagos, decretos, movimientos: new Map([[id, accion?.movimientos ?? []]]),
  });
  const notasDeDecretos = new Map(decretos.map((x) => [x.id, x.nota]));
  const hoy = d.hoy.getTime();
  const proximos = [
    ...d.pagosPendientes
      .filter((p) => p.instrumentoId === id && p.fechaEx.getTime() < hoy && p.fechaPago.getTime() >= hoy)
      .map((p) => aDecreto(p, dominioEmisor, "PAGO_PENDIENTE", d.hoy, controlados, notasDeDecretos)),
    ...d.proximos.filter((p) => p.instrumentoId === id && p.fechaEx.getTime() >= hoy).map((p) => aDecreto(p, dominioEmisor, "PROXIMO", d.hoy, controlados, notasDeDecretos)),
    ...d.pagosPendientesUsd.filter((p) => p.instrumentoId === id && p.fechaEx.getTime() < hoy && p.fechaPago.getTime() >= hoy).map((p) => aDecretoUsd(p, dominioEmisor, "PAGO_PENDIENTE")),
    ...d.proximosUsd.filter((p) => p.instrumentoId === id && p.fechaEx.getTime() >= hoy).map((p) => aDecretoUsd(p, dominioEmisor, "PROXIMO")),
  ].sort((a, b) => a.fechaEx.getTime() - b.fechaEx.getTime() || a.cuota - b.cuota || porId(a, b));
  const anios = [...new Set(pagos.filter((p) => p.tipo !== TIPO_FRACCION_ESCISION).map((p) => p.fechaPago.getUTCFullYear()))].sort((a, b) => b - a);
  const pagadoPorAnio = anios.flatMap((anio) => pagadoDelAnio(pagos, anio, d.hoy) ?? []);
  const ultimos12Meses = pagadoNeto(pagos, d.hoy).porEspecie.find((e) => e.instrumentoId === id) ?? null;
  if (proximos.length === 0 && pagadoPorAnio.length === 0 && decretos.length === 0 && controlados.length === 0) return { tipo: "DATOS_INSUFICIENTES", motivo: "SIN_DECRETOS" };
  return { tipo: "OK", valor: { proximos, pagadoPorAnio, ultimos12Meses } };
}
