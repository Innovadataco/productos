/**
 * De los resultados de las funciones puras (src/dividendos/) a la vista de /dividendos: todo en texto de Colombia y en geometría de SVG, sin Decimal,
 * Date ni BigInt. Puro: sin base, reloj ni red. Los textos son los de textos-dividendos.ts (los del mockup aprobado).
 * - La rentabilidad del portafolio sale de `rentabilidades` (neto 12 m ÷ costo del tablero); los diales comparten una escala dinámica.
 * - Cada evento de Yahoo trae sus chips: lo que cuadra, con ✓; todo lo demás, «por verificar». Nada se descarta.
 */
import { etiquetaMes, geometriaBarras } from "@/dividendos/barras";
import { VENTANA_COBRADO_DIAS, type EventoControlado, type Hallazgo } from "@/dividendos/controles";
import { escalaDelDial, geometriaDial } from "@/dividendos/dial";
import type { Pagado } from "@/dividendos/pagado";
import type { Proyeccion } from "@/dividendos/proyeccion";
import type { Rentabilidades } from "@/dividendos/rentabilidad";
import type { Decimal, DecretoEnUsdEntrada } from "@/dividendos/tipos";
import { dolares } from "@/datos-oficiales/decretos/moneda";
import { cop, fecha, numero } from "../tablero/formato";
import { HORIZONTES } from "./parametros";
import * as T from "./textos-dividendos";
import type { BloqueUsdVista, ChipVista, ClaveHorizonte, DialVista, FilaPagadoVista, FilaProyeccionVista, FilaUsdVista, FilaYahooVista, OpcionHorizonte, ProyeccionVista, TarjetaYahooVista, VistaDividendos } from "./tipos";

export interface ResultadosPanel {
  readonly hoy: Date;
  /** Id de la especie → nemotécnico. */
  readonly nemotecnicos: ReadonlyMap<string, string>;
  readonly pagado: Pagado;
  readonly rentabilidades: Rentabilidades;
  readonly proyeccion: Proyeccion;
  readonly controlados: readonly EventoControlado[];
  /** Los decretos en USD (DIV-USD): solo se muestran, aparte; nada de lo de arriba los recibe. */
  readonly decretosEnUsd?: readonly DecretoEnUsdEntrada[];
  readonly horizonte: ClaveHorizonte;
  /** Nemotécnicos de las especies sin costo todavía (salidas sin asignar a un lote): no entran en la rentabilidad. */
  readonly sinCosto?: readonly string[];
  /** Avisos de la lectura (topes). */
  readonly avisos?: readonly string[];
}

/** Decimal.js: ROUND_HALF_UP. Se usa el número y no la constante: este módulo es solo texto y no importa el cliente de la base. */
const REDONDEO_MITAD_ARRIBA = 4;
const CENTAVOS = 2;
const TOPE_BYTES_TEXTO = 64;

const pesos = (v: Decimal): string => cop(v.toDecimalPlaces(0, REDONDEO_MITAD_ARRIBA).toNumber());
const porcentaje = (pct: Decimal): string => numero(pct.toNumber(), CENTAVOS);
const dia = (d: Date): string => d.toISOString().slice(0, 10);

/** Valor por acción: sin decimales si es entero, con 2 si no («$ 44», «$ 4,51»). */
function valorAccion(v: Decimal): string {
  const r = v.toDecimalPlaces(CENTAVOS, REDONDEO_MITAD_ARRIBA);
  return r.isInteger() ? cop(r.toNumber()) : `$ ${numero(r.toNumber(), CENTAVOS)}`;
}

/** Diferencia con signo: «−$ 19,40», «+$ 100», «−$ 6.000». */
function diferenciaConSigno(v: Decimal): string {
  const r = v.toDecimalPlaces(CENTAVOS, REDONDEO_MITAD_ARRIBA);
  const magnitud = r.abs();
  const cuerpo = magnitud.isInteger() ? numero(magnitud.toNumber(), 0) : numero(magnitud.toNumber(), CENTAVOS);
  return `${r.isNegative() ? "−" : "+"}$ ${cuerpo}`;
}

const escalaTexto = (escala: number): string => numero(escala, Number.isInteger(escala) ? 0 : 1);
const orden = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function dials(r: ResultadosPanel, nemo: (id: string) => string): VistaDividendos["dials"] {
  const porEspecie = r.rentabilidades.porEspecie.flatMap((e) => (e.pct === null ? [] : [{ id: e.instrumentoId, nemo: nemo(e.instrumentoId), pct: e.pct, costo: e.costo }])).sort((a, b) => orden(a.nemo, b.nemo));
  const portafolio = r.rentabilidades.portafolio.pct;
  if (portafolio === null || porEspecie.length === 0) return { nota: "", items: [], vacio: T.SIN_COSTO_NOTA };
  const escala = escalaDelDial([portafolio.toNumber(), ...porEspecie.map((e) => e.pct.toNumber())]);
  const promedio = porEspecie.reduce((s, e) => s + e.pct.toNumber(), 0) / porEspecie.length;
  const item = (clave: string, titulo: string, pct: Decimal, esPortafolio: boolean): DialVista => {
    const valor = porcentaje(pct);
    return { clave, titulo, valor, aria: T.ariaDial(titulo, valor, escalaTexto(escala)), geometria: geometriaDial(pct.toNumber(), escala, esPortafolio ? promedio : null), esPortafolio };
  };
  const costos = porEspecie.map((e) => `${e.nemo} ${pesos(e.costo)}`).join(", ");
  return {
    nota: T.notaDiales(escalaTexto(escala), numero(promedio, CENTAVOS), costos, r.sinCosto ?? [], escala > 1),
    items: [item("portafolio", T.DIAL_PORTAFOLIO, portafolio, true), ...porEspecie.map((e) => item(e.id, e.nemo, e.pct, false))],
    vacio: null,
  };
}

function pagado(r: ResultadosPanel, nemo: (id: string) => string): VistaDividendos["pagado"] {
  const pctDe = new Map(r.rentabilidades.porEspecie.map((e) => [e.instrumentoId, e.pct] as const));
  const filas = r.pagado.porEspecie
    .map((e): FilaPagadoVista => {
      const pct = pctDe.get(e.instrumentoId) ?? null;
      return { especie: nemo(e.instrumentoId), pagos: String(e.pagos), ultimoPago: fecha(e.ultimoPago), neto: pesos(e.neto), rentabilidad: pct === null ? T.SIN_DATO : `${porcentaje(pct)} %` };
    })
    .sort((a, b) => orden(a.especie, b.especie));
  const p = r.rentabilidades.portafolio;
  const pie: FilaPagadoVista | null =
    filas.length === 0
      ? null
      : { especie: T.DIAL_PORTAFOLIO, pagos: String(r.pagado.pagosTotal), ultimoPago: "", neto: pesos(r.pagado.netoTotal), rentabilidad: p.pct === null ? T.SIN_DATO : `${pesos(p.neto)} ÷ ${pesos(p.costo)} = ${porcentaje(p.pct)} %` };
  return { filas, pie, vacio: filas.length === 0 ? T.SIN_PAGOS_NOTA : null };
}

const chip = (texto: string, tono: ChipVista["tono"]): ChipVista => ({ texto, tono });

/** Los chips y las notas de un hallazgo. Lo que cuadra, en verde; lo demás, «por verificar». */
export function deHallazgo(h: Hallazgo): { readonly chip: ChipVista; readonly nota?: string } {
  switch (h.codigo) {
    case "CUADRA_DECRETO":
    case "CUADRA_COBRADO":
      return { chip: chip(T.CHIP[h.codigo], "ok") };
    case "DIFERENCIA_COBRADO":
      return { chip: chip(T.chipDiferencia(diferenciaConSigno(h.diferencia), h.diferencia.isNegative()), "med") };
    case "SIN_COBRO":
      return { chip: chip(T.chipSinCobro(VENTANA_COBRADO_DIAS), "med") };
    case "DECRETO_DISTINTO":
      return { chip: chip(T.CHIP.DECRETO_DISTINTO, "med"), nota: T.notaDecreto(h.decretoValores.map(valorAccion)) };
    case "CAMBIO_VALOR":
      return { chip: chip(T.chipCambio(valorAccion(h.anterior), valorAccion(h.actual)), "med") };
    case "DUPLICADO":
    case "ATIPICO":
      return { chip: chip(T.CHIP[h.codigo], "med") };
  }
}

function yahoo(r: ResultadosPanel, nemo: (id: string) => string): VistaDividendos["yahoo"] {
  const recientes = [...r.controlados].sort((a, b) => b.evento.instante.getTime() - a.evento.instante.getTime() || orden(nemo(a.evento.instrumentoId), nemo(b.evento.instrumentoId)));
  const piezas = recientes.map((c) => {
    const hallazgos = c.hallazgos.map(deHallazgo);
    return {
      clave: c.evento.id,
      especie: nemo(c.evento.instrumentoId),
      fecha: fecha(c.evento.dia),
      valor: valorAccion(c.evento.valor),
      chips: hallazgos.map((h) => h.chip),
      notas: hallazgos.flatMap((h) => (h.nota === undefined ? [] : [h.nota])),
    };
  });
  const tono = (chips: readonly ChipVista[]): TarjetaYahooVista["tono"] => (chips.length === 0 ? "neutro" : chips.every((c) => c.tono === "ok") ? "ok" : "med");
  return {
    tarjetas: piezas.slice(0, T.TARJETAS_YAHOO_MAXIMAS).map((p): TarjetaYahooVista => ({ ...p, tono: tono(p.chips) })),
    filas: piezas.map((p): FilaYahooVista => ({ clave: p.clave, especie: p.especie, fecha: p.fecha, valor: p.valor, chips: p.chips, notas: p.notas })),
    vacio: piezas.length === 0 ? T.YAHOO_SIN_DATOS : null,
    recortadas: piezas.length > T.TARJETAS_YAHOO_MAXIMAS ? T.notaRecortadas(T.TARJETAS_YAHOO_MAXIMAS, piezas.length) : null,
  };
}

function proyeccion(r: ResultadosPanel, nemo: (id: string) => string): ProyeccionVista {
  const p = r.proyeccion;
  const periodo = HORIZONTES[r.horizonte].texto;
  const total = pesos(p.total);
  const decretado = pesos(p.totalDecretado);
  const supuesto = pesos(p.totalSupuesto);
  const g = geometriaBarras(p.porMes);
  const partes = p.porMes.flatMap((m) => [
    ...(m.decretadoBruto.gt(0) ? [`${etiquetaMes(m.mes)} ${pesos(m.decretadoBruto)} decretado`] : []),
    ...(m.supuestoBruto.gt(0) ? [`${etiquetaMes(m.mes)} ${pesos(m.supuestoBruto)} supuesto`] : []),
  ]);
  const filas = p.pagos.map((x, i): FilaProyeccionVista => ({ clave: `${x.dia}-${x.instrumentoId}-${x.cuota}-${i}`, mes: etiquetaMes(x.mes), especie: nemo(x.instrumentoId), bruto: pesos(x.bruto), origen: x.origen === "DECRETADO" ? "Decretado" : "Supuesto" }));
  return {
    clave: r.horizonte,
    periodo,
    corte: fecha(p.desde),
    hasta: fecha(p.hasta),
    total,
    decretadoTexto: decretado,
    supuestoTexto: supuesto,
    vacia: p.pagos.length === 0,
    ancho: g.ancho,
    alto: g.alto,
    baseY: g.baseY,
    barras: g.barras.map((b) => ({
      geometria: { mes: b.mes, etiqueta: b.etiqueta, etiquetaCorta: b.etiquetaCorta, x: b.x, ancho: b.ancho, centro: b.centro, yTotal: b.yTotal, segmentos: b.segmentos.map((s) => ({ serie: s.serie, y: s.y, alto: s.alto })) },
      totalTexto: pesos(b.total),
    })),
    aria: T.ariaProyeccion(periodo, total, decretado, supuesto, partes),
    filas,
    sinDecretoAnterior: p.sinDecretoAnterior.length > 0 ? T.notaSinDecretoAnterior(p.sinDecretoAnterior.map(nemo).sort(orden)) : null,
  };
}

/** Los decretos en USD, por especie, fecha ex y cuota: el valor tal cual, con su unidad. null si no hay. */
function enUsd(r: ResultadosPanel, nemo: (id: string) => string): BloqueUsdVista | null {
  const ds = r.decretosEnUsd ?? [];
  if (ds.length === 0) return null;
  const filas = [...ds]
    .sort((a, b) => orden(nemo(a.instrumentoId), nemo(b.instrumentoId)) || a.fechaEx.getTime() - b.fechaEx.getTime() || a.cuota - b.cuota || orden(a.id, b.id))
    .map((d): FilaUsdVista => ({ clave: d.id, especie: nemo(d.instrumentoId), cuota: String(d.cuota), valor: dolares(d.valorPorAccionUsd.toFixed()), fechaEx: fecha(dia(d.fechaEx)), fechaPago: fecha(dia(d.fechaPago)) }));
  return { nota: T.USD_NOTA, filas };
}

export function aVistaDividendos(r: ResultadosPanel): VistaDividendos {
  const nemo = (id: string): string => (r.nemotecnicos.get(id) ?? "?").slice(0, TOPE_BYTES_TEXTO);
  const p = r.rentabilidades.portafolio;
  const selector: OpcionHorizonte[] = (Object.keys(HORIZONTES) as ClaveHorizonte[]).map((clave) => ({ clave, texto: HORIZONTES[clave].texto, href: `?h=${clave}`, actual: clave === r.horizonte }));
  return {
    corte: fecha(dia(r.hoy)),
    netoAcumulado: { titulo: T.NETO_TITULO, valor: pesos(r.pagado.netoTotal), nota: T.notaNeto(r.pagado.pagosTotal, r.pagado.porEspecie.length) },
    rentabilidad: {
      titulo: T.RENTABILIDAD_TITULO,
      valor: p.pct === null ? T.SIN_DATO : `${porcentaje(p.pct)} %`,
      nota: p.pct === null ? T.SIN_COSTO_NOTA : T.notaRentabilidad(pesos(p.neto), pesos(p.costo), p.sinPosicion),
    },
    dials: dials(r, nemo),
    pagado: pagado(r, nemo),
    yahoo: yahoo(r, nemo),
    proyeccion: proyeccion(r, nemo),
    enUsd: enUsd(r, nemo),
    selector,
    avisos: r.avisos ?? [],
  };
}
