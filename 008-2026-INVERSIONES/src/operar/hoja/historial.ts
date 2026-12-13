/**
 * El historial de la hoja de vida (HOJA-1), puro: una tabla cronológica con lo más reciente arriba y sus totales.
 * Columnas: fecha · tipo (compra, venta, dividendo o evento) · cantidad · precio · comisión · resultado.
 * - Compra y venta salen de las órdenes aprobadas. El resultado de una venta es la suma de sus asignaciones FIFO
 *   (`resultadosPorVenta` de src/tablero/realizada.ts), la misma cuenta que suma el tablero en «realizada»; una venta repartida
 *   en dos lotes es UNA fila.
 * - Dividendo: el neto recibido. Evento: los eventos corporativos van DENTRO de la tabla, con su fecha: una fila por escisión de la
 *   especie (origen o destino), con las acciones que recibió si es el destino (el lote del evento, sin precio ni resultado: no hay
 *   flujo); la fracción que pagó es otra fila (su monto es resultado realizado, a costo 0, con la fecha de su pago). Un lote de
 *   escisión sin su evento leído, o una fracción sin él, sale como fila suelta.
 * - Los totales cubren TODAS las filas, también las que el tope omite; `realizado`, `dividendos` y `comisiones` son los de la fila
 *   del tablero de la especie. Una especie incompleta o sin movimientos no tiene tabla: se dice por qué.
 */
import { resultadosPorVenta } from "../../tablero/realizada";
import { asignacionesDeVenta, comisionesDe, dividendosDe, realizadoDe } from "./cuentas";
import type { DatosEspecie, EventoHoja, FilaHistorial, Historial, Seccion } from "./tipos";

/** Cuántas filas viaja la tabla; las demás se cuentan en `filasOmitidas`. */
export const TOPE_FILAS_HISTORIAL = 500;

const masReciente = (a: FilaHistorial, b: FilaHistorial): number =>
  b.fecha.getTime() - a.fecha.getTime() || (a.clave < b.clave ? 1 : a.clave > b.clave ? -1 : 0);

const CLASE_EVENTO = (e: EventoHoja, id: string) => ({ rol: e.origenId === id ? ("ORIGEN" as const) : ("DESTINO" as const), contraparte: e.origenId === id ? e.destinoNemotecnico : e.origenNemotecnico });

function filasDe(d: DatosEspecie): FilaHistorial[] {
  const resultados = resultadosPorVenta(asignacionesDeVenta(d));
  const id = d.instrumento.id;
  const sinEvento = { evento: null } as const;
  const deOrdenes = d.ordenes.map((o): FilaHistorial => ({
    clave: `orden:${o.id}`, fecha: o.fecha, tipo: o.lado === "COMPRA" ? "COMPRA" : "VENTA", cantidad: o.cantidad, precio: o.precio, comision: o.comision,
    resultado: o.lado === "VENTA" ? (resultados.get(o.id) ?? null) : null, ...sinEvento,
  }));
  const deLosEventos = d.eventos.map((e): FilaHistorial => {
    const recibidas = d.lotes.filter((l) => l.origen === "ESCISION" && l.eventoId === e.id);
    return {
      clave: `evento:${e.id}`, fecha: e.fecha, tipo: "EVENTO", cantidad: recibidas.length > 0 ? recibidas.reduce((s, l) => s + l.cantidad, 0n) : null,
      precio: null, comision: null, resultado: null, evento: { tipo: e.tipo, ...CLASE_EVENTO(e, id), razon: e.razon },
    };
  });
  const conocidos = new Set(d.eventos.map((e) => e.id));
  const deDividendos = d.dividendos.map((x): FilaHistorial => ({
    clave: `dividendo:${x.id}`, fecha: x.fechaPago, tipo: x.tipo === "FRACCION_ESCISION" ? "EVENTO" : "DIVIDENDO", cantidad: null, precio: null, comision: null, resultado: x.montoNeto,
    evento: x.tipo === "FRACCION_ESCISION" ? { tipo: "ESCISION", rol: null, contraparte: null, razon: null } : null,
  }));
  const deLotesSueltos = d.lotes.filter((l) => l.origen === "ESCISION" && (l.eventoId === null || !conocidos.has(l.eventoId))).map((l): FilaHistorial => ({
    clave: `lote:${l.id}`, fecha: l.fecha, tipo: "EVENTO", cantidad: l.cantidad, precio: null, comision: null, resultado: null,
    evento: { tipo: "ESCISION", rol: null, contraparte: null, razon: null },
  }));
  return [...deOrdenes, ...deLosEventos, ...deDividendos, ...deLotesSueltos].sort(masReciente);
}

export function armarHistorial(d: DatosEspecie): Seccion<Historial> {
  if (d.incompleta) return { tipo: "DATOS_INSUFICIENTES", motivo: "ESPECIE_INCOMPLETA" };
  const filas = filasDe(d);
  if (filas.length === 0) return { tipo: "DATOS_INSUFICIENTES", motivo: "SIN_MOVIMIENTOS" };
  const compras = d.ordenes.filter((o) => o.lado === "COMPRA");
  const ventas = d.ordenes.filter((o) => o.lado === "VENTA");
  const acciones = (os: typeof compras) => os.reduce((s, o) => s + o.cantidad, 0n);
  return {
    tipo: "OK",
    valor: {
      filas: filas.slice(0, TOPE_FILAS_HISTORIAL),
      filasOmitidas: Math.max(0, filas.length - TOPE_FILAS_HISTORIAL),
      totales: {
        compras: compras.length, ventas: ventas.length, accionesCompradas: acciones(compras), accionesVendidas: acciones(ventas),
        realizado: realizadoDe(d), dividendos: dividendosDe(d), comisiones: comisionesDe(d),
      },
    },
  };
}
