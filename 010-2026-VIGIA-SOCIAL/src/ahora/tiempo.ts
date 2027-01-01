/** Horas y días en la zona del cliente. Puro: «ahora» siempre llega de fuera. */
import type { Momento } from "@/pantallas/contrato/ahora";

const MINUTO_MS = 60_000;
const DIA_MS = 86_400_000;
const MINUTOS_POR_HORA = 60;

export interface Reloj {
  readonly anio: number;
  readonly mes: number;
  readonly dia: number;
  readonly hora: number;
  readonly minuto: number;
}

/** Lo que marcan el calendario y el reloj de pared de la zona. */
export function relojDe(en: Date, zona: string): Reloj {
  const partes = new Intl.DateTimeFormat("en-US", {
    timeZone: zona,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
  }).formatToParts(en);
  const de = (tipo: Intl.DateTimeFormatPartTypes) => Number(partes.find((p) => p.type === tipo)?.value);
  return { anio: de("year"), mes: de("month"), dia: de("day"), hora: de("hour"), minuto: de("minute") };
}

const diaDe = ({ anio, mes, dia }: Reloj) => Date.UTC(anio, mes - 1, dia) / DIA_MS;

/** 0 = hoy, -1 = ayer, 1 = mañana. */
export const diasDesde = (en: Date, ahora: Date, zona: string): number =>
  diaDe(relojDe(en, zona)) - diaDe(relojDe(ahora, zona));

export const horaDeReloj = ({ hora, minuto }: Pick<Reloj, "hora" | "minuto">): string =>
  `${hora}:${String(minuto).padStart(2, "0")}`;

/** «las 9:10», pero «la 1:05». */
export const conArticulo = (hhmm: string): string => `${hhmm.startsWith("1:") ? "la" : "las"} ${hhmm}`;

export const fechaCorta = (en: Date, zona: string): string =>
  new Intl.DateTimeFormat("es-CO", { timeZone: zona, day: "numeric", month: "long" }).format(en);

/** «10:50», «ayer, 23:50»; más lejos, la fecha (con la hora solo si ya pasó). */
export function etiquetaDe(en: Date, ahora: Date, zona: string): string {
  const hhmm = horaDeReloj(relojDe(en, zona));
  const dias = diasDesde(en, ahora, zona);
  if (dias === 0) return hhmm;
  if (dias === -1) return `ayer, ${hhmm}`;
  if (dias === 1) return `mañana, ${hhmm}`;
  return dias > 0 ? fechaCorta(en, zona) : `${fechaCorta(en, zona)}, ${hhmm}`;
}

export const hastaLas = (en: Date, ahora: Date, zona: string): string => `Hasta ${conDia(en, ahora, zona)}`;
export const desdeLas = (en: Date, ahora: Date, zona: string): string => `Desde ${conDia(en, ahora, zona)}`;

/** «las 14:06», «las 23:50 de ayer», «las 9:10 del 12 de enero». */
function conDia(en: Date, ahora: Date, zona: string): string {
  const base = `${conArticulo(horaDeReloj(relojDe(en, zona)))}`;
  const dias = diasDesde(en, ahora, zona);
  if (dias === 0) return base;
  return dias === -1 ? `${base} de ayer` : `${base} del ${fechaCorta(en, zona)}`;
}

export const momentoDe = (en: Date, ahora: Date, zona: string): Momento => ({
  iso: en.toISOString(),
  etiqueta: etiquetaDe(en, ahora, zona),
});

/** La hora en punto, en el reloj de la zona, en que cae ese instante. */
export function inicioDeHora(en: Date, zona: string): Date {
  const minuto = Math.floor(en.getTime() / MINUTO_MS);
  return new Date((minuto - relojDe(en, zona).minuto) * MINUTO_MS);
}

/**
 * El primer instante de hoy en la zona, buscado al minuto: así vale también el día en que el horario de verano se salta
 * la medianoche.
 */
export function medianocheDe(ahora: Date, zona: string): Date {
  const hoy = diaDe(relojDe(ahora, zona));
  let antes = Math.floor((ahora.getTime() - 2 * DIA_MS) / MINUTO_MS);
  let despues = Math.floor(ahora.getTime() / MINUTO_MS);
  while (despues - antes > 1) {
    const medio = Math.floor((antes + despues) / 2);
    if (diaDe(relojDe(new Date(medio * MINUTO_MS), zona)) < hoy) antes = medio;
    else despues = medio;
  }
  return new Date(despues * MINUTO_MS);
}

/** El inicio de cada tramo de reloj, de la medianoche al que está corriendo. */
export function tramosDeHoy(ahora: Date, zona: string): readonly [Date, ...Date[]] {
  const inicio = medianocheDe(ahora, zona);
  const tramos: [Date, ...Date[]] = [inicio];
  let actual = inicio;
  for (;;) {
    const faltan = MINUTOS_POR_HORA - relojDe(actual, zona).minuto;
    actual = new Date(actual.getTime() + faltan * MINUTO_MS);
    if (actual > ahora) return tramos;
    tramos.push(actual);
  }
}
