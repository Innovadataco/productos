/** De las filas de la base a los tipos de la lectura. Un dato que no se entiende no se inventa. */
import { ErrorMostrable } from "@/errores";
import { MOTIVOS_DE_PAUSA, type MotivoPausa } from "@/gasto/pausa";
import type { EstadoRelectura } from "./almacen";
import { estadoInicial } from "./recorrido";
import type { Desde, EstadoFuente, FechasDePropia, Fuente, Recorrido } from "./tipos";

export type Fila = Record<string, unknown>;

export class ErrorRespuestaDeLectura extends ErrorMostrable {
  constructor() {
    super("La base devolvió un dato de lectura que no se entiende.");
    this.name = "ErrorRespuestaDeLectura";
  }
}

function exigir<T>(valor: unknown, es: (v: unknown) => v is T): T {
  if (!es(valor)) throw new ErrorRespuestaDeLectura();
  return valor;
}

const esTexto = (v: unknown): v is string => typeof v === "string";
const esEntero = (v: unknown): v is number => Number.isInteger(v);
const esMotivo = (v: unknown): v is MotivoPausa => MOTIVOS_DE_PAUSA.some((m) => m === v);
const esLogico = (v: unknown): v is boolean => typeof v === "boolean";
const esFecha = (v: unknown): v is Date => v instanceof Date;

const oNulo = <T>(valor: unknown, es: (v: unknown) => v is T): T | null => (valor === null ? null : exigir(valor, es));

function desdeDe(f: Fila): Desde {
  return f.desde_id === null
    ? { tipo: "fecha", fecha: exigir(f.desde_fecha, esFecha) }
    : { tipo: "id", id: exigir(f.desde_id, esTexto) };
}

function recorridoDe(f: Fila): Recorrido | null {
  if (f.por_pagina === null) return null;
  return {
    desde: desdeDe(f),
    porPagina: exigir(f.por_pagina, esEntero),
    cursor: oNulo(f.cursor, esTexto),
    candidata: oNulo(f.candidata, esTexto),
    recibidas: exigir(f.recibidas, esEntero),
    iniciadoEn: exigir(f.iniciado_en, esFecha),
  };
}

export function fuenteDe(fuente: Fuente, f: Fila | undefined): EstadoFuente {
  if (!f) return estadoInicial(fuente);
  return {
    fuente,
    marca: oNulo(f.marca, esTexto),
    marcaEn: oNulo(f.marca_en, esFecha),
    recorrido: recorridoDe(f),
    vueltas: exigir(f.vueltas, esEntero),
    descartadas: exigir(f.descartadas, esEntero),
    apartadas: exigir(f.apartadas, esEntero),
    posibleHueco: exigir(f.posible_hueco, esLogico),
    dudosoHasta: oNulo(f.dudoso_hasta, esFecha),
    historiaParcial: exigir(f.historia_parcial, esLogico),
  };
}

/** Sin fila, todo nulo. Los días llegan ya como texto AAAA-MM-DD. */
export function relecturaDe(f: Fila = {}): EstadoRelectura {
  const fecha = (v: unknown) => oNulo(v ?? null, esFecha);
  const dia = (v: unknown) => oNulo(v ?? null, esTexto);
  return {
    horaHasta: fecha(f.relectura_hora_hasta),
    horaNoAntesDe: fecha(f.relectura_hora_no_antes_de),
    horaDia: dia(f.hora_dia),
    horaAciertoEn: fecha(f.hora_acierto_en),
    horaSinAciertoDesde: dia(f.hora_sin_acierto_desde),
    dia: dia(f.relectura_dia),
    diaAciertoEn: fecha(f.dia_acierto_en),
    diaSinAciertoDesde: dia(f.dia_sin_acierto_desde),
    seguidoresDia: dia(f.seguidores_dia),
    seguidoresAciertoEn: fecha(f.seguidores_acierto_en),
    seguidoresSinAciertoDesde: dia(f.seguidores_sin_acierto_desde),
    propioFallas: exigir(f.propio_fallas ?? 0, esEntero),
    propioHasta: fecha(f.propio_hasta),
    propioMotivo: oNulo(f.propio_motivo ?? null, esMotivo),
    propioSinLeerDesde: fecha(f.propio_sin_leer_desde),
    extrasNoAntesDe: fecha(f.extras_no_antes_de),
  };
}

export const propiaDe = (f: Fila): FechasDePropia => ({
  creadaEn: exigir(f.creada_en, esFecha),
  cifraEn: oNulo(f.cifra_en, esFecha),
});
