/**
 * El encabezado de la hoja de vida (HOJA-1), puro: lo que se ve a la vista sin abrir nada.
 * - Línea 1: nombre, nemotécnico, precio actual con su hora (Yahoo del día) o, sin él, el último cierre con su fecha, y la
 *   variación del día. El precio de Yahoo llega ya armado por `precioYahooDelDia` (src/operar/pantalla/precio-yahoo.ts): su hora
 *   y su marca de «dato viejo» son las de esa función; aquí solo se entrega con su valor numérico.
 * - Cifras: «tiene N acciones · costo promedio $X» y «resultado total $Y»: a la vista SOLO el monto, sin porcentaje (veredicto del
 *   Líder, 28-11). De dónde sale va en `desglose`, para un plegado.
 *   resultado total = realizado + no realizado + dividendos − comisiones: es `gananciaTotalDe` de la fila del tablero de la
 *   especie (src/tablero/calculo.ts), que se arma con `calcularTablero`: ni una cuenta propia. Se mide con el ÚLTIMO CIERRE, no
 *   con el precio de Yahoo del día, y dice con qué cierre. Las comisiones van aparte (se restan del total; el costo es sin ellas).
 *   El único porcentaje es el del tablero, `rentabilidadPct` (no realizado / costo de lo que se tiene), y va en el desglose, rotulado
 *   «no realizado»: el tablero no define uno del total y aquí no se inventa.
 * Cada pieza es una `Seccion` con su motivo: nunca un 0 inventado. No recomienda nada.
 */
import { Prisma } from "@prisma/client";
import { calcularTablero, gananciaTotalDe, type EntradaEspecie, type FilaTablero } from "../../tablero/calculo";
import { comisionesDe, dividendosDe, hayMovimientos, realizadoDe } from "./cuentas";
import type { DatosEspecie, Encabezado, PosicionMostrada, PrecioMostrado, ResultadoTotal, Seccion, VariacionDia } from "./tipos";

const CERO = new Prisma.Decimal(0);
const CIEN = new Prisma.Decimal(100);

/** El precio del día de Yahoo, ya con su hora de Bogotá y su marca de retraso. */
export interface PrecioActualEntrada {
  readonly precio: Prisma.Decimal;
  readonly hora: string;
  readonly viejo: boolean;
}

const insuficiente = (motivo: Extract<Seccion<never>, { tipo: "DATOS_INSUFICIENTES" }>["motivo"]): Seccion<never> => ({ tipo: "DATOS_INSUFICIENTES", motivo });

function entradaDelTablero(d: DatosEspecie): EntradaEspecie {
  const ultimo = d.ultimosCierres[0];
  return {
    instrumentoId: d.instrumento.id, nemotecnico: d.instrumento.nemotecnico ?? "?", cantidad: d.posicion?.cantidad ?? 0n, costoVivo: d.posicion?.costoVivo ?? CERO, // `?? CERO`: solo sin posición (cerrada, cantidad 0)
    ...(d.posicion?.costoVivoConComision == null ? {} : { costoConComision: d.posicion.costoVivoConComision }),
    cierre: ultimo ? { precio: ultimo.precio, fecha: ultimo.fecha, verificado: ultimo.verificado, traidoEn: ultimo.traidoEn, fuente: ultimo.fuente } : null,
    realizada: realizadoDe(d), dividendos: dividendosDe(d), comisiones: comisionesDe(d), lotesVivos: d.posicion?.lotesVivos ?? 0, serie: [],
  };
}

/** La fila del tablero de esta especie (la misma de `calcularTablero`); null si quedó incompleta, porque el tablero la saca. */
export function filaDeLaEspecie(d: DatosEspecie): FilaTablero | null {
  if (d.incompleta) return null;
  const t = calcularTablero([entradaDelTablero(d)]);
  return t.filas[0] ?? t.cerradas[0] ?? null;
}

function precioDe(d: DatosEspecie, yahoo: PrecioActualEntrada | null): Seccion<PrecioMostrado> {
  if (yahoo !== null) return { tipo: "OK", valor: { precio: yahoo.precio, origen: "YAHOO", fecha: null, hora: yahoo.hora, viejo: yahoo.viejo } };
  const ultimo = d.ultimosCierres[0];
  if (ultimo === undefined) return insuficiente("SIN_CIERRES");
  return { tipo: "OK", valor: { precio: ultimo.precio, origen: "CIERRE", fecha: ultimo.fecha, hora: null, viejo: false } };
}

function variacionDe(d: DatosEspecie, precio: Seccion<PrecioMostrado>): Seccion<VariacionDia> {
  if (precio.tipo !== "OK") return insuficiente("SIN_CIERRES");
  // Con el precio de hoy, contra el último cierre anterior a hoy; con un cierre, contra el cierre anterior a él.
  const base = precio.valor.origen === "YAHOO" ? d.ultimosCierres.find((c) => c.fecha.getTime() < d.hoy.getTime()) : d.ultimosCierres[1];
  if (base === undefined || !base.precio.gt(0)) return insuficiente("SIN_CIERRE_PREVIO");
  const absoluta = precio.valor.precio.sub(base.precio);
  return { tipo: "OK", valor: { absoluta, pct: absoluta.div(base.precio).mul(CIEN), contraFecha: base.fecha } };
}

function posicionDe(d: DatosEspecie): Seccion<PosicionMostrada> {
  if (d.incompleta) return insuficiente("ESPECIE_INCOMPLETA");
  if (d.posicion === null || d.posicion.cantidad <= 0n) return { tipo: "SIN_POSICION" };
  const { cantidad, costoVivo, costoVivoConComision } = d.posicion;
  return { tipo: "OK", valor: { cantidad, costoPromedio: costoVivo.div(cantidad.toString()), costoVivo, costoPromedioConComision: costoVivoConComision === null ? null : costoVivoConComision.div(cantidad.toString()) } };
}

function resultadoDe(d: DatosEspecie): Seccion<ResultadoTotal> {
  if (d.incompleta) return insuficiente("ESPECIE_INCOMPLETA");
  if (!hayMovimientos(d)) return insuficiente("SIN_MOVIMIENTOS");
  const fila = filaDeLaEspecie(d);
  if (fila === null) return insuficiente("ESPECIE_INCOMPLETA");
  // Una viva sin cierre no tiene «no realizado»: no se entrega un total a medias.
  if (fila.cantidad > 0n && fila.sinVender === null) return insuficiente("SIN_CIERRES");
  const total = gananciaTotalDe(fila);
  return {
    tipo: "OK",
    valor: {
      total,
      medidoConCierre: fila.cantidad > 0n && fila.cierre !== null ? fila.cierre.fecha : null,
      desglose: {
        realizado: fila.realizada, noRealizado: { monto: fila.sinVender ?? CERO, rentabilidadPct: fila.rentabilidadPct },
        dividendos: fila.dividendos, comisiones: fila.comisiones,
      },
    },
  };
}

export function armarEncabezado(d: DatosEspecie, yahoo: PrecioActualEntrada | null): Encabezado {
  const precio = precioDe(d, yahoo);
  return {
    instrumentoId: d.instrumento.id, nemotecnico: d.instrumento.nemotecnico, nombre: d.instrumento.nombre,
    precio, variacionDia: variacionDe(d, precio), posicion: posicionDe(d), resultadoTotal: resultadoDe(d),
  };
}
