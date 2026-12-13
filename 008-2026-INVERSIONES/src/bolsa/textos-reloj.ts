/**
 * Textos del reloj de la bolsa. Días y meses en tablas fijas, sin formateadores de idioma: el servidor y el navegador
 * dan exactamente lo mismo. Solo informan la hora y el estado; no dicen qué hacer.
 */
import { fechaEnBogota } from "@/precios/horario";
import type { Apertura, EstadoBolsa } from "./estado-bolsa";

export interface TextosReloj {
  readonly fecha: string;
  readonly estado: string;
  readonly completo: string;
  readonly dateTime: string;
}

const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"] as const;
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"] as const;
const MS_POR_MINUTO = 60_000;
const MS_POR_DIA = 24 * 60 * MS_POR_MINUTO;
const MINUTOS_POR_HORA = 60;
const DESFASE_COT_MS = 5 * 60 * MS_POR_MINUTO;
const UMBRALES_ANUNCIO = [30, 15, 5, 1] as const;

const dosCifras = (n: number): string => String(n).padStart(2, "0");
const hora = (minutosDelDia: number): string => `${Math.floor(minutosDelDia / MINUTOS_POR_HORA)}:${dosCifras(minutosDelDia % MINUTOS_POR_HORA)}`;
const capitalizada = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);

/** La hora de Colombia de un instante, cortada al minuto. */
function enColombia(ahoraUtc: Date): { dia: Date; minutos: number } {
  const dia = fechaEnBogota(ahoraUtc);
  const minutos = Math.floor((ahoraUtc.getTime() - (dia.getTime() + DESFASE_COT_MS)) / MS_POR_MINUTO);
  return { dia, minutos };
}

export function textoFecha(ahoraUtc: Date): string {
  const { dia, minutos } = enColombia(ahoraUtc);
  const nombreDia = capitalizada(DIAS[dia.getUTCDay()]!);
  return `${nombreDia} ${dia.getUTCDate()} de ${MESES[dia.getUTCMonth()]} de ${dia.getUTCFullYear()} · ${hora(minutos)} COT`;
}

export function dateTimeIso(ahoraUtc: Date): string {
  const { dia, minutos } = enColombia(ahoraUtc);
  const fecha = `${dia.getUTCFullYear()}-${dosCifras(dia.getUTCMonth() + 1)}-${dosCifras(dia.getUTCDate())}`;
  return `${fecha}T${dosCifras(Math.floor(minutos / MINUTOS_POR_HORA))}:${dosCifras(minutos % MINUTOS_POR_HORA)}:00-05:00`;
}

function duracion(minutos: number): string {
  if (minutos < MINUTOS_POR_HORA) return `${minutos} min`;
  const horas = Math.floor(minutos / MINUTOS_POR_HORA);
  const resto = minutos % MINUTOS_POR_HORA;
  return resto === 0 ? `${horas} h` : `${horas} h ${resto} min`;
}

function cuando(abre: Apertura, hoy: Date): string {
  const diasDeDiferencia = Math.round((abre.dia.getTime() - hoy.getTime()) / MS_POR_DIA);
  const a = `a las ${hora(abre.minutosCot)}`;
  if (diasDeDiferencia === 0) return `abre hoy ${a}`;
  if (diasDeDiferencia === 1) return `abre mañana ${a}`;
  const mes = abre.dia.getUTCMonth() === hoy.getUTCMonth() ? "" : ` de ${MESES[abre.dia.getUTCMonth()]}`;
  return `abre el ${DIAS[abre.dia.getUTCDay()]} ${abre.dia.getUTCDate()}${mes} ${a}`;
}

function cuerpoDelEstado(estado: EstadoBolsa, ahoraUtc: Date): string {
  switch (estado.tipo) {
    case "ABIERTA":
      return `Cierre de la bolsa en ${estado.faltanMs < MS_POR_MINUTO ? "menos de 1 min" : duracion(estado.minutosFaltan)}`;
    case "SUBASTA":
      return `Subasta de cierre · termina hacia las ${hora(enColombia(estado.terminaHacia).minutos)}`;
    case "PREPARACION":
      return `Preparación de apertura · abre a las ${hora(enColombia(estado.abreEn).minutos)}`;
    case "CERRADA": {
      const base = estado.motivo === "FESTIVO" ? "Bolsa cerrada (festivo)" : "Bolsa cerrada";
      return estado.abre === null ? base : `${base} · ${cuando(estado.abre, fechaEnBogota(ahoraUtc))}`;
    }
  }
}

/** El texto del estado, con las advertencias que correspondan. */
export function textoEstado(estado: EstadoBolsa, ahoraUtc: Date, sinConfirmar = false): string {
  const dia31 = estado.dia31Dic ? " · horario del día por verificar" : "";
  const festivos = estado.calendarioSinAnio ? " (festivos por verificar)" : "";
  const hora = sinConfirmar ? " · hora sin confirmar" : "";
  return `${cuerpoDelEstado(estado, ahoraUtc)}${festivos}${dia31}${hora}`;
}

export function textosReloj(ahoraUtc: Date, estado: EstadoBolsa, sinConfirmar = false): TextosReloj {
  const fecha = textoFecha(ahoraUtc);
  const texto = textoEstado(estado, ahoraUtc, sinConfirmar);
  return { fecha, estado: texto, completo: `${fecha} · ${texto}`, dateTime: dateTimeIso(ahoraUtc) };
}

/**
 * Lo que mueve el anuncio del lector de pantalla: solo cambia con el tipo de estado o al cruzar 30, 15, 5 y 1 minutos
 * antes de la apertura o del cierre.
 */
export function claveAnuncio(estado: EstadoBolsa): string {
  if (estado.tipo !== "ABIERTA" && estado.tipo !== "PREPARACION") return estado.tipo;
  const umbral = UMBRALES_ANUNCIO.filter((u) => estado.minutosFaltan <= u).at(-1);
  return `${estado.tipo}:${umbral ?? "lejos"}`;
}
