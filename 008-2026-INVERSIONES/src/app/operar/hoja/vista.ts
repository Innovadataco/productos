/**
 * La vista de la hoja de vida de una acción (H10), pura: de los datos de UNA especie (`DatosEspecie`), el precio de Yahoo del día y los cálculos de
 * la carga (la proyección simulada UNA vez y el análisis del portafolio) arma un objeto SERIALIZABLE (`VistaHoja`: texto y números, sin Decimal,
 * bigint ni Date) con lo que va a la vista (la línea, dos cifras, la gráfica, tres renglones) y los seis plegados. No calcula nada que ya exista:
 * el encabezado, los renglones, el historial, los dividendos, el comportamiento, el riesgo, el plan y lo que la IA dijo antes son los de src/operar/hoja.
 * Un estado que no es el normal (sin posición, datos insuficientes) lo dice con su aviso y no pinta ninguna cifra inventada. Informa; no aconseja.
 */
import type { Analisis } from "@/analisis/tipos";
import { CON_COMISIONES, SIN_CIFRA, SIN_COMISIONES } from "@/app/_comun/costo-dos-cifras-textos";
import { cop, fecha, pct } from "@/app/tablero/formato";
import { diaIso } from "@/operar/hoja/dia";
import { armarEncabezado, type PrecioActualEntrada } from "@/operar/hoja/encabezado";
import { armarRenglonDividendo, armarRenglonPlan } from "@/operar/hoja/renglones";
import { asignacionesDeVenta } from "@/operar/hoja/cuentas";
import { dolares, NOTA_USD_SIN_CONVERTIR } from "@/datos-oficiales/decretos/moneda";
import type { ProyeccionHoja } from "@/operar/hoja/proyeccion";
import type { DatosEspecie, Encabezado, RenglonProyeccion, Seccion } from "@/operar/hoja/tipos";
import { textoPesos } from "@/operar/simulador/textos";
import { resultadosPorVenta } from "@/tablero/realizada";
import { pesosFijos } from "../../dividendos/serializar-esperados";
import type { MotivoTurno } from "../../proyecciones/turno";
import type { PropsGraficaHoja } from "./GraficaHoja";
import { armarIaPrevia } from "./RecomendacionesHoja";
import {
  armarVistaComportamiento, armarVistaDividendos, armarVistaHistorial, armarVistaPlan, desgloseDelResultado, textoDeRegla, tonoDe,
} from "./vista-plegables";
import {
  avisoInsuficiente, avisoSinPosicion, ERROR_PROYECCION, ESTIMADO, HOY, MOTIVO_INSUFICIENTE, ROTULOS, SIN_DECRETOS, SIN_POSICION, SIN_REGLA, textoRechazo, textoSinProyeccion, unaOVarias,
} from "./textos";
import { masRecientes, TOPE_CIERRES_VISTA, TOPE_FECHAS_EX_VISTA, TOPE_ORDENES_VISTA } from "./tope";
import type { CifraVista, EsperadosPorDecreto, LineaVista, RenglonesVista, RenglonProyeccionVista, VistaHoja, VistaProyeccion } from "./tipos-vista";
import type { Prisma } from "@prisma/client";

export type { EstadoHoja, VistaHoja } from "./tipos-vista";

/** Lo que la carga calcula dentro de su turno (o por qué no pudo). */
export type CalculoHoja =
  | {
      readonly tipo: "CALCULADO";
      /** El renglón de 12 m y el plegable salen de la MISMA simulación. */
      readonly renglon: Seccion<RenglonProyeccion>;
      readonly proyeccion: Seccion<ProyeccionHoja>;
      readonly analisis: Seccion<Analisis>;
    }
  /** El turno no se dio: sin proyección; el análisis, que se leyó antes, puede venir igual. */
  | { readonly tipo: "RECHAZADO"; readonly motivo: MotivoTurno; readonly reintentarEnS: number; readonly analisis?: Seccion<Analisis> };

export interface EntradaVistaHoja {
  readonly datos: DatosEspecie;
  readonly yahoo: PrecioActualEntrada | null;
  readonly calculo: CalculoHoja;
  /** Los esperados de la especie por decreto (INV-SPEC-18 · F4); sin ellos, cada próximo trae `esperado: null`. */
  readonly esperados?: EsperadosPorDecreto;
}

/** El precio actual con el que se proyecta y el día al que corresponde: el de Yahoo (de hoy) o el último cierre con su fecha; sin ninguno, null. */
export function referenciaDeLaHoja(datos: DatosEspecie, yahoo: PrecioActualEntrada | null): { readonly referencia: Prisma.Decimal | null; readonly fecha: Date } {
  const precio = armarEncabezado(datos, yahoo).precio;
  if (precio.tipo !== "OK") return { referencia: null, fecha: datos.hoy };
  return { referencia: precio.valor.precio, fecha: precio.valor.fecha ?? datos.hoy };
}

// ───────────── La línea y las dos cifras ─────────────
function lineaDe(e: Encabezado): LineaVista {
  if (e.precio.tipo !== "OK") return { precio: null, cuando: null, viejo: false, variacion: null };
  const p = e.precio.valor;
  const v = e.variacionDia;
  const pctDia = v.tipo === "OK" ? v.valor.pct.toNumber() : null;
  return {
    precio: textoPesos(p.precio),
    cuando: p.origen === "YAHOO" ? `${p.hora} · ${HOY}` : `cierre del ${fecha(diaIso(p.fecha!))}`,
    viejo: p.viejo,
    variacion: v.tipo !== "OK" || pctDia === null ? null : {
      texto: `${pctDia > 0 ? "▲" : pctDia < 0 ? "▼" : "="} ${pct(pctDia)}`, tono: tonoDe(Math.round(pctDia * 10) / 10), contra: `contra el cierre del ${fecha(diaIso(v.valor.contraFecha))}`,
    },
  };
}

const motivoDe = (s: Exclude<Seccion<unknown>, { tipo: "OK" }>): string =>
  s.tipo === "DATOS_INSUFICIENTES" ? MOTIVO_INSUFICIENTE[s.motivo] : s.tipo === "SIN_POSICION" ? SIN_POSICION : "no se pudo calcular";

function cifraResultado(e: Encabezado): CifraVista {
  const r = e.resultadoTotal;
  if (r.tipo !== "OK") return { valor: null, tono: "neutro", nota: motivoDe(r) };
  const total = r.valor.total;
  return { valor: cop(total.toNumber(), true), tono: total.gt(0) ? "gain" : total.lt(0) ? "loss" : "neutro", nota: r.valor.medidoConCierre === null ? "lo realizado y los dividendos" : `medido con el cierre del ${fecha(diaIso(r.valor.medidoConCierre))}` };
}

function cifraCosto(e: Encabezado): CifraVista {
  const p = e.posicion;
  if (p.tipo !== "OK") return { valor: null, tono: "neutro", nota: p.tipo === "SIN_POSICION" ? SIN_POSICION : motivoDe(p) };
  const dos = { sin: textoPesos(p.valor.costoPromedio), con: p.valor.costoPromedioConComision === null ? null : textoPesos(p.valor.costoPromedioConComision) };
  return { valor: `${dos.sin} ${SIN_COMISIONES} · ${dos.con ?? SIN_CIFRA} ${CON_COMISIONES}`, dos, tono: "neutro", nota: `por acción · ${unaOVarias(Number(p.valor.cantidad), "acción", "acciones")}` };
}

// ───────────── Los tres renglones ─────────────
function renglonDividendo(datos: DatosEspecie): RenglonesVista["dividendo"] {
  const s = armarRenglonDividendo(datos);
  if (s.tipo !== "OK") return { rotulo: ROTULOS.dividendoProximo, texto: SIN_DECRETOS };
  const r = s.valor;
  if (r.moneda === "USD") {
    // DIV-USD: en dólares, sin convertir y sin signo de pesos.
    if (r.estado === "PAGO_PENDIENTE") return { rotulo: ROTULOS.dividendoPendiente, texto: `${dolares(r.brutoEstimadoUsd!.toFixed())} ${ESTIMADO} (${NOTA_USD_SIN_CONVERTIR}) · pago ${fecha(diaIso(r.fechaPago))}` };
    return { rotulo: ROTULOS.dividendoProximo, texto: `${dolares(r.valorPorAccionUsd.toFixed())} por acción (${NOTA_USD_SIN_CONVERTIR}) · ex ${fecha(diaIso(r.fechaEx))}` };
  }
  // el estimado de un decreto, con dos decimales fijos (pesosFijos), como el «Estimado» del plegable
  if (r.estado === "PAGO_PENDIENTE") return { rotulo: ROTULOS.dividendoPendiente, texto: `${pesosFijos(r.brutoEstimado!)} ${ESTIMADO} · pago ${fecha(diaIso(r.fechaPago))}` };
  return { rotulo: ROTULOS.dividendoProximo, texto: `${textoPesos(r.valorPorAccion)} por acción · ex ${fecha(diaIso(r.fechaEx))}` };
}

function renglonPlan(datos: DatosEspecie): RenglonesVista["plan"] {
  const s = armarRenglonPlan(datos);
  if (s.tipo !== "OK") return { rotulo: ROTULOS.plan, texto: SIN_REGLA };
  const [primera, ...otras] = s.valor.reglas;
  const mas = otras.length === 0 ? "" : ` · y ${unaOVarias(otras.length, "regla más", "reglas más")}`;
  return { rotulo: ROTULOS.plan, texto: `${textoDeRegla(primera!)}${mas}` };
}

function renglonProyeccion(calculo: CalculoHoja): RenglonProyeccionVista {
  const base = { rotulo: ROTULOS.proyeccion, mediana: null, rango: null };
  if (calculo.tipo === "RECHAZADO") return { ...base, texto: textoRechazo(calculo.motivo, calculo.reintentarEnS) };
  const s = calculo.renglon;
  if (s.tipo === "DATOS_INSUFICIENTES") return { ...base, texto: textoSinProyeccion(s.motivo) };
  if (s.tipo !== "OK") return { ...base, texto: ERROR_PROYECCION };
  const { mediana, rango } = s.valor;
  return { rotulo: ROTULOS.proyeccion, mediana: cop(mediana), rango: `rango p5–p95: ${cop(rango.p5)} a ${cop(rango.p95)}`, texto: null };
}

// ───────────── La gráfica ─────────────
function graficaDe(datos: DatosEspecie, e: Encabezado): PropsGraficaHoja {
  const id = datos.instrumento.id;
  const accion = datos.entradas.posiciones.find((p) => p.tipo === "ACCION" && p.instrumentoId === id);
  const cierres = (accion?.tipo === "ACCION" ? accion.cierres : []).slice(-TOPE_CIERRES_VISTA);
  const resultados = resultadosPorVenta(asignacionesDeVenta(datos));
  // Las listas de la gráfica tienen tope (las más recientes): lo que queda fuera se cuenta y la gráfica lo dice.
  const ordenes = masRecientes(datos.ordenes, (o) => o.fecha, (o) => o.id, TOPE_ORDENES_VISTA);
  const decretos = masRecientes(datos.decretos, (x) => x.fechaEx, (x) => x.id, TOPE_FECHAS_EX_VISTA);
  // El monto recibido de un decreto solo se dice si el pago es inequívoco: un decreto y un pago ese día. Se cuentan UNA vez por día de pago (no una pasada por decreto).
  const decretosPorPago = new Map<number, number>();
  for (const x of datos.decretos) decretosPorPago.set(x.fechaPago.getTime(), (decretosPorPago.get(x.fechaPago.getTime()) ?? 0) + 1);
  const pagosPorDia = new Map<number, number[]>();
  for (const x of datos.dividendos) if (x.tipo !== "FRACCION_ESCISION") pagosPorDia.set(x.fechaPago.getTime(), [...(pagosPorDia.get(x.fechaPago.getTime()) ?? []), x.montoNeto.toNumber()]);
  const recibido = (fechaPago: Date): number | null => {
    const suyos = pagosPorDia.get(fechaPago.getTime());
    return decretosPorPago.get(fechaPago.getTime()) === 1 && suyos?.length === 1 ? suyos[0]! : null;
  };
  const regla = datos.reglas.filter((r) => r.instrumentoId === id && (r.condicion === "CIERRE_BAJO" || r.condicion === "CIERRE_SOBRE") && r.nivel !== null).sort((a, b) => (a.id < b.id ? -1 : 1))[0];
  return {
    nemo: datos.instrumento.nemotecnico ?? datos.instrumento.nombre,
    cierres: { dias: cierres.map((c) => diaIso(c.dia)), valores: cierres.map((c) => c.precio) },
    ordenes: ordenes.vistas.map((o) => ({
      id: o.id, fecha: diaIso(o.fecha), lado: o.lado, cantidad: Number(o.cantidad), precio: o.precio.toNumber(),
      resultado: o.lado === "VENTA" ? (resultados.get(o.id)?.toNumber() ?? null) : null,
    })),
    fechasEx: decretos.vistas.map((x) => ({ id: x.id, fecha: diaIso(x.fechaEx), valor: x.valorPorAccion.toNumber(), resultado: recibido(x.fechaPago) })),
    escisiones: datos.eventos.filter((x) => x.tipo === "ESCISION").map((x) => ({ id: x.id, fecha: diaIso(x.fecha) })),
    costoPromedio: e.posicion.tipo === "OK" ? e.posicion.valor.costoPromedio.toNumber() : null,
    regla: regla === undefined ? null : { texto: `Regla ${textoPesos(regla.nivel!)}`, nivel: regla.nivel!.toNumber() },
    hoy: diaIso(datos.hoy),
    omitidas: ordenes.omitidas + decretos.omitidas,
  };
}

// ───────────── La vista ─────────────
function proyeccionDe(calculo: CalculoHoja): VistaProyeccion {
  return calculo.tipo === "RECHAZADO" ? { tipo: "RECHAZADA", texto: textoRechazo(calculo.motivo, calculo.reintentarEnS) } : calculo.proyeccion;
}

/** El estado, su aviso y el motivo que ese aviso ya dice (el mismo texto que usan las notas de las cifras): un solo mensaje por motivo. */
function estadoDe(e: Encabezado, nemo: string): Pick<VistaHoja, "estado" | "aviso"> & { readonly motivo: string | null } {
  if (e.precio.tipo === "DATOS_INSUFICIENTES") return { estado: "DATOS_INSUFICIENTES", aviso: avisoInsuficiente(e.precio.motivo), motivo: motivoDe(e.precio) };
  if (e.posicion.tipo === "DATOS_INSUFICIENTES") return { estado: "DATOS_INSUFICIENTES", aviso: avisoInsuficiente(e.posicion.motivo), motivo: motivoDe(e.posicion) };
  if (e.posicion.tipo === "SIN_POSICION") return { estado: "SIN_POSICION", aviso: avisoSinPosicion(nemo), motivo: motivoDe(e.posicion) };
  return { estado: "NORMAL", aviso: null, motivo: null };
}

/** Una cifra sin valor cuyo motivo ya dice el aviso queda en «—» sin nota; si su motivo es otro, lo conserva. */
const sinRepetir = (c: CifraVista, motivo: string | null): CifraVista => (c.valor === null && motivo !== null && c.nota === motivo ? { ...c, nota: "" } : c);

export function armarVistaHoja({ datos, yahoo, calculo, esperados }: EntradaVistaHoja): VistaHoja {
  const e = armarEncabezado(datos, yahoo);
  const nemo = datos.instrumento.nemotecnico ?? datos.instrumento.nombre;
  const estado = estadoDe(e, nemo);
  const resultado = e.resultadoTotal;
  const analisis: Seccion<Analisis> = calculo.analisis ?? { tipo: "ERROR", codigo: "CALCULO_FALLIDO" };
  const desglose = desgloseDelResultado(resultado.tipo === "OK" ? resultado.valor.total : null, resultado.tipo === "OK" ? resultado.valor.desglose : null);
  return {
    id: datos.instrumento.id, nemo, nombre: datos.instrumento.nombre, estado: estado.estado, aviso: estado.aviso,
    linea: lineaDe(e),
    cifras: { resultado: sinRepetir(cifraResultado(e), estado.motivo), costo: sinRepetir(cifraCosto(e), estado.motivo) },
    grafica: graficaDe(datos, e),
    renglones: { dividendo: renglonDividendo(datos), plan: renglonPlan(datos), proyeccion: renglonProyeccion(calculo) },
    historial: armarVistaHistorial(datos, desglose),
    dividendos: armarVistaDividendos(datos, esperados),
    comportamiento: armarVistaComportamiento(datos, analisis),
    plan: armarVistaPlan(datos),
    proyeccion: proyeccionDe(calculo),
    iaPrevia: armarIaPrevia(),
  };
}
