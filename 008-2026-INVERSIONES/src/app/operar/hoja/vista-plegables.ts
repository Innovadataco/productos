/**
 * Los cuatro plegados con tablas de la hoja de vida (H10): historial, dividendos, comportamiento y riesgo, y su plan. Puro: toma las secciones que ya
 * armó src/operar/hoja (armarHistorial, armarDividendos, comportamientoYRiesgo, armarPlan: ni una cuenta propia) y las pasa a texto. Lo que
 * no se puede decir va con su motivo, nunca como un 0. Las notas de los decretos viajan como TEXTO (la pantalla no las interpreta).
 */
import { Prisma } from "@prisma/client";
import type { Analisis } from "@/analisis/tipos";
import { cop, fecha, numero, pct } from "@/app/tablero/formato";
import { dolares, NOTA_USD_SIN_CONVERTIR } from "@/datos-oficiales/decretos/moneda";
import { comportamientoYRiesgo } from "@/operar/hoja/comportamiento";
import { armarDividendos } from "@/operar/hoja/dividendos";
import { porcentaje } from "@/operar/hoja/fila-riesgo";
import { armarHistorial } from "@/operar/hoja/historial";
import { armarPlan } from "@/operar/hoja/plan";
import { comportamientoDeRangos, NOTA_PRECIO_AJUSTADO, RANGOS, ROTULO_VOLATILIDAD_RANGO, type ComportamientoRango } from "@/operar/hoja/rangos";
import type { AccionEntrada } from "@/proyecciones/tipos";
import type { ReglaLeida } from "@/plan/lectura";
import { textoPesos } from "@/operar/simulador/textos";
import { textoAccionDecision } from "../../_plan/textos";
import { textoReglaCorta } from "../textos";
import { pesosFijos } from "../../dividendos/serializar-esperados";
import { TOPE_NOTA_DECRETO } from "./tope";
import {
  ETIQUETAS_RANGO, SIN_DIVIDENDOS, SIN_HISTORIAL_INCOMPLETA, SIN_HISTORIAL_MOVIMIENTOS, SIN_PLAN, SIN_RIESGO, unaOVarias,
} from "./textos";
import type {
  CambioVista, CambiosVersionVista, DecisionVista, DesgloseVista, EsperadosPorDecreto, FilaHistorialVista, FilaRangoVista, PagadoVista, ProximoVista, RiesgoVista, Tono, VistaComportamiento,
  VistaDividendos, VistaHistorial, VistaPlan,
} from "./tipos-vista";
import { diaIso } from "@/operar/hoja/dia";
import type { DatosEspecie, DecisionConResultado, DecretoProximo, FilaHistorial, FuenteDecreto, ResultadoPlazo, Seccion } from "@/operar/hoja/tipos";

const DEC = (v: number): Prisma.Decimal => new Prisma.Decimal(v);
const diaTexto = (d: Date): string => fecha(diaIso(d));
const NADA = "—";

export const tonoDe = (v: number): Tono => (v > 0 ? "gain" : v < 0 ? "loss" : "neutro");
const tonoDec = (v: Prisma.Decimal): Tono => (v.gt(0) ? "gain" : v.lt(0) ? "loss" : "neutro");
const dinero = (v: Prisma.Decimal): string => cop(v.toNumber(), true);

export const textoDeRegla = (r: ReglaLeida): string =>
  textoReglaCorta({ accion: r.accion, cantidad: r.cantidad === null ? null : r.cantidad.toString(), condicion: r.condicion, nivel: r.nivel === null ? null : r.nivel.toString(), detalle: r.detalle });

// ───────────── Historial ─────────────
const TIPO_FILA = { COMPRA: "Compra", VENTA: "Venta", DIVIDENDO: "Dividendo", EVENTO: "Evento" } as const;

function detalleEvento(f: FilaHistorial): string | null {
  if (f.tipo !== "EVENTO") return null;
  if (f.clave.startsWith("dividendo:")) return "Escisión · fracción pagada en efectivo";
  const e = f.evento;
  const quien = e?.rol === "ORIGEN" ? "esta acción fue el origen" : e?.rol === "DESTINO" ? "esta acción nació de ella" : "sin el detalle del evento";
  return `Escisión · ${quien}${e?.contraparte ? ` · con ${e.contraparte}` : ""}${e?.razon ? ` · razón ${numero(e.razon.toNumber(), 4)}` : ""}`;
}

function filaDeHistorial(f: FilaHistorial): FilaHistorialVista {
  return {
    clave: f.clave, fecha: diaTexto(f.fecha), tipo: TIPO_FILA[f.tipo], detalle: detalleEvento(f),
    cantidad: f.cantidad === null ? NADA : numero(Number(f.cantidad)), precio: f.precio === null ? NADA : textoPesos(f.precio),
    comision: f.comision === null ? NADA : textoPesos(f.comision), resultado: f.resultado === null ? NADA : dinero(f.resultado),
    tono: f.resultado === null ? "neutro" : tonoDec(f.resultado),
  };
}

export function desgloseDelResultado(resultado: Prisma.Decimal | null, desglose: { realizado: Prisma.Decimal; noRealizado: { monto: Prisma.Decimal; rentabilidadPct: Prisma.Decimal | null }; dividendos: Prisma.Decimal; comisiones: Prisma.Decimal } | null): DesgloseVista[] {
  if (resultado === null || desglose === null) return [];
  const noRealizado = `${dinero(desglose.noRealizado.monto)}${desglose.noRealizado.rentabilidadPct === null ? "" : ` (${pct(desglose.noRealizado.rentabilidadPct.toNumber())})`}`;
  return [
    { rotulo: "Realizado", valor: dinero(desglose.realizado), tono: tonoDec(desglose.realizado) },
    { rotulo: "No realizado", valor: noRealizado, tono: tonoDec(desglose.noRealizado.monto) },
    { rotulo: "Dividendos recibidos", valor: cop(desglose.dividendos.toNumber()), tono: "neutro" },
    { rotulo: "Comisiones", valor: cop(-desglose.comisiones.toNumber(), true), tono: "neutro" },
    { rotulo: "Resultado total", valor: dinero(resultado), tono: tonoDec(resultado) },
  ];
}

export function armarVistaHistorial(d: DatosEspecie, desglose: readonly DesgloseVista[]): VistaHistorial {
  const h = armarHistorial(d);
  if (h.tipo !== "OK") return { tipo: "VACIO", texto: h.tipo === "DATOS_INSUFICIENTES" && h.motivo === "ESPECIE_INCOMPLETA" ? SIN_HISTORIAL_INCOMPLETA : SIN_HISTORIAL_MOVIMIENTOS };
  const { filas, filasOmitidas, totales } = h.valor;
  const total = filas.length + filasOmitidas;
  return {
    tipo: "OK", resumen: unaOVarias(total, "movimiento", "movimientos"), desglose, filas: filas.map(filaDeHistorial),
    omitidas: filasOmitidas > 0 ? `Se muestran los ${filas.length} movimientos más recientes; hay ${filasOmitidas} más.` : null,
    totales: `${unaOVarias(totales.compras, "compra", "compras")} · ${unaOVarias(totales.ventas, "venta", "ventas")} · ${numero(Number(totales.accionesCompradas))} acciones compradas · ${numero(Number(totales.accionesVendidas))} vendidas`,
  };
}

// ───────────── Dividendos ─────────────
const recortar = (t: string | null, tope: number): string | null => (t === null ? null : t.slice(0, tope));

/** «$ 25 por acción»; un decreto en USD (DIV-USD), «US$ 0,20 por acción (en USD, no se convierte)»: tal cual, sin convertir. */
const valorDelDecreto = (p: DecretoProximo): string =>
  p.moneda === "USD" ? `${dolares(p.valorPorAccionUsd.toFixed())} por acción (${NOTA_USD_SIN_CONVERTIR})` : `${textoPesos(p.valorPorAccion)} por acción`;

function estimadoDelDecreto(p: DecretoProximo): string | null {
  const acciones = numero(Number(p.tenencia));
  if (p.moneda === "USD") return p.brutoEstimadoUsd === null ? null : `${dolares(p.brutoEstimadoUsd.toFixed())} bruto (estimado, con ${acciones} acciones; ${NOTA_USD_SIN_CONVERTIR})`;
  return p.brutoEstimado === null ? null : `${pesosFijos(p.brutoEstimado)} bruto (estimado, con ${acciones} acciones)`;
}

/** El rótulo visible de la fuente: la sigla de la SFC o la BVC, «el emisor» (nunca la sigla interna EMISOR) o «sin fuente reconocida». */
function rotuloDeFuente(fuente: FuenteDecreto): ProximoVista["fuente"] {
  if (fuente === null) return "sin fuente reconocida";
  return fuente === "EMISOR" ? "el emisor" : fuente;
}

/** La clave con la que se une un esperado a su decreto: el id Y la versión (un esperado de otra versión no se une). */
export const claveDeDecretoVigente = (id: string, version: number): string => `${id}#${version}`;

/** Sin `esperados` (o sin el de este decreto), `esperado` es null: la vista de los dividendos no depende de que haya esperados. */
export function armarVistaDividendos(d: DatosEspecie, esperados?: EsperadosPorDecreto): VistaDividendos {
  const s = armarDividendos(d);
  if (s.tipo !== "OK") return { tipo: "VACIO", texto: SIN_DIVIDENDOS };
  const { proximos, pagadoPorAnio, ultimos12Meses } = s.valor;
  return {
    tipo: "OK",
    resumen: proximos.length === 0 ? "sin próximos" : unaOVarias(proximos.length, "próximo", "próximos"),
    proximos: proximos.map((p): ProximoVista => ({
      clave: p.id, clase: p.clase === "PROXIMO" ? "Próximo" : "Pago pendiente", valor: valorDelDecreto(p), ex: diaTexto(p.fechaEx), pago: diaTexto(p.fechaPago),
      estimado: estimadoDelDecreto(p),
      fuente: rotuloDeFuente(p.fuente),
      referencia: p.referencia.tipo === "ENLACE" ? { tipo: "ENLACE", href: p.referencia.href } : { tipo: "TEXTO", texto: (p.referencia.tipo === "RADICADO" ? `radicado ${p.referencia.radicado}` : p.referencia.texto).slice(0, TOPE_NOTA_DECRETO) },
      nota: recortar(p.nota, TOPE_NOTA_DECRETO), chips: p.chips, notas: p.notas,
      esperado: esperados?.get(claveDeDecretoVigente(p.id, p.version)) ?? null,
    })),
    pagados: pagadoPorAnio.map((a): PagadoVista => ({
      anio: String(a.anio), pagos: unaOVarias(a.pagos, "pago", "pagos"), neto: cop(a.neto.toNumber()), detalle: a.detalle.map((x) => ({ fecha: diaTexto(x.fechaPago), neto: cop(x.neto.toNumber()) })),
    })),
    ultimos12: ultimos12Meses === null ? null : `Últimos 12 meses: ${cop(ultimos12Meses.neto.toNumber())} netos en ${unaOVarias(ultimos12Meses.pagos, "pago", "pagos")}`,
  };
}

// ───────────── Comportamiento y riesgo ─────────────
function filaDeRango(r: ComportamientoRango, clave: keyof typeof ETIQUETAS_RANGO): FilaRangoVista {
  const base = { rango: ETIQUETAS_RANGO[clave], variacion: NADA, tono: "neutro" as const, maximo: NADA, minimo: NADA, volatilidad: NADA, caida: NADA, ruedas: NADA };
  if (r.estado !== "CALCULADO") return { ...base, estado: "TEXTO", texto: r.texto, ruedas: r.estado === "DATOS_INSUFICIENTES" ? numero(r.ruedas) : NADA };
  return {
    rango: base.rango, estado: "CALCULADO", variacion: pct(r.variacion * 100), tono: tonoDe(r.variacion),
    maximo: `${textoPesos(DEC(r.maximo.precio))} · ${fecha(r.maximo.dia)}`, minimo: `${textoPesos(DEC(r.minimo.precio))} · ${fecha(r.minimo.dia)}`,
    volatilidad: porcentaje(r.volatilidadAnual), caida: r.caidaMaxima.estado === "CAIDA" ? `−${porcentaje(r.caidaMaxima.fraccion)}` : "sin caída", ruedas: numero(r.ruedas), texto: null,
  };
}

export function armarVistaComportamiento(d: DatosEspecie, analisis: Seccion<Analisis>): VistaComportamiento {
  const id = d.instrumento.id;
  const accion = d.entradas.posiciones.find((p): p is AccionEntrada => p.tipo === "ACCION" && p.instrumentoId === id);
  const rangos = analisis.tipo === "OK" ? comportamientoYRiesgo({ analisis: analisis.valor, historia: d.entradas, instrumentoId: id }).rangos : comportamientoDeRangos(d.entradas, accion);
  const filas = RANGOS.map((k) => filaDeRango(rangos[k], k));
  const riesgo: RiesgoVista = riesgoDe(d, analisis);
  const aviso = RANGOS.map((k) => rangos[k]).find((r): r is Extract<ComportamientoRango, { estado: "CALCULADO" }> => r.estado === "CALCULADO" && r.avisoEvento !== null)?.avisoEvento ?? null;
  const calculados = filas.filter((f) => f.estado === "CALCULADO").length;
  return { resumen: calculados === 0 ? "datos insuficientes" : "precio ajustado", rangos: filas, rotuloVolatilidad: ROTULO_VOLATILIDAD_RANGO, aviso, nota: NOTA_PRECIO_AJUSTADO, riesgo };
}

function riesgoDe(d: DatosEspecie, analisis: Seccion<Analisis>): RiesgoVista {
  if (analisis.tipo !== "OK") return { tipo: "TEXTO", texto: SIN_RIESGO };
  const r = comportamientoYRiesgo({ analisis: analisis.valor, historia: d.entradas, instrumentoId: d.instrumento.id }).riesgo;
  if (r.estado !== "EN_PORTAFOLIO") return { tipo: "TEXTO", texto: r.texto };
  return { tipo: "FILA", peso: r.peso, ventanas: r.ventanas, volatilidad: r.volatilidad, rotuloVolatilidad: r.rotuloVolatilidad, caida: r.caida, dividendo: r.dividendo, contribucion: r.contribucion };
}

// ───────────── Su plan ─────────────
const VEREDICTO = { FUNCIONO: "Funcionó", NO_FUNCIONO: "No funcionó", NEUTRO: "Neutro" } as const;

function textoPlazo(p: ResultadoPlazo): { readonly texto: string; readonly tono: Tono } {
  switch (p.estado) {
    case "PENDIENTE": return { texto: "Pendiente", tono: "neutro" };
    case "SIN_PRECIO": return { texto: "Sin precio", tono: "neutro" };
    case "SIN_ORDEN": return { texto: "Sin orden enlazada", tono: "neutro" };
    case "SIN_RESULTADO": return { texto: "Sin resultado", tono: "neutro" };
    case "MEDIDO": {
      const veredicto = p.veredicto === null ? "Sin veredicto" : VEREDICTO[p.veredicto];
      const pesos = p.resultadoPesos === null ? "" : ` · ${dinero(p.resultadoPesos)}`;
      return { texto: `${veredicto}${pesos}${p.escisionEnVentana ? " · hubo una escisión en la ventana" : ""}`, tono: p.veredicto === "FUNCIONO" ? "gain" : p.veredicto === "NO_FUNCIONO" ? "loss" : "neutro" };
    }
  }
}

function decisionVista(x: DecisionConResultado): DecisionVista {
  const a = textoPlazo(x.d30);
  const b = textoPlazo(x.d90);
  return {
    clave: x.id, fecha: diaTexto(x.fecha), accion: `${textoAccionDecision(x.accion, x.excepcion)}${x.cantidad === null ? "" : ` ${numero(Number(x.cantidad))} acciones`}`,
    d30: a.texto, d90: b.texto, tono30: a.tono, tono90: b.tono,
  };
}

export function armarVistaPlan(d: DatosEspecie): VistaPlan {
  const s = armarPlan(d);
  if (s.tipo !== "OK") return { resumen: "sin regla", vacio: SIN_PLAN, vigente: null, cambios: [], decisiones: [], decisionesCortadas: null };
  const { vigente, cambios, decisiones, decisionesCortadas } = s.valor;
  return {
    resumen: vigente === null ? "sin regla vigente" : `versión ${vigente.version} · vigente`, vacio: null,
    vigente: vigente === null ? null : { titulo: `Versión ${vigente.version}`, desde: vigente.vigenteDesde === null ? null : diaTexto(vigente.vigenteDesde), reglas: vigente.reglas.map(textoDeRegla) },
    cambios: cambios.map((c): CambiosVersionVista => ({
      titulo: `Versión ${c.desde} → ${c.hasta} · ${diaTexto(c.vigenteDesde)}`, motivo: c.motivo,
      lineas: c.cambios.map((x): CambioVista =>
        x.tipo === "CAMBIA" ? { marca: "cambia", texto: `${textoDeRegla(x.despues)} (antes: ${textoDeRegla(x.antes)})` }
        : { marca: x.tipo === "APARECE" ? "aparece" : "desaparece", texto: textoDeRegla(x.regla) }),
      iguales: c.iguales > 0 ? `${unaOVarias(c.iguales, "regla igual", "reglas iguales")}` : null,
    })),
    decisiones: decisiones.length === 0 ? [] : decisiones.map(decisionVista),
    decisionesCortadas: decisionesCortadas ? "Hay más decisiones que las mostradas: se muestran las más recientes." : null,
  };
}

