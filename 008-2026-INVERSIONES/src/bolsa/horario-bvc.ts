/**
 * Horario de la rueda de acciones de la BVC y regla del horario de verano de EE. UU. Módulo puro: sin reloj, sin formateadores
 * de idioma, sin red ni base.
 *
 * La tabla de la BVC, leída literal, dice 8:30 a 14:55 «hora de Nueva York». Lo observado el 27-nov-2026 (Nueva York y
 * Colombia a la misma hora) fue una rueda de 9:30 a 16:00 hora de Colombia, así que se modela alineada con Nueva York:
 * preparación 9:15, continuo 9:30 a 15:55 y subasta de cierre hasta las 16:00 (la BVC da ±60 s aleatorios).
 * El horario de verano de EE. UU. nunca se ha observado aquí: por verificar con la BVC (`verificado: false`).
 */
export interface HoraMinuto {
  readonly hora: number;
  readonly minuto: number;
}

export const HORARIO_BVC = {
  zona: "America/New_York",
  fuente: "bvc.com.co/renta-variable-descripcion-general, leída 2026-11-27",
  verificado: false,
  /** Horas de Nueva York. */
  preparacion: { hora: 9, minuto: 15 },
  apertura: { hora: 9, minuto: 30 },
  finContinuo: { hora: 15, minuto: 55 },
  finSubasta: { hora: 16, minuto: 0 },
  /** Hora local de Colombia, sin preparación ni subasta. */
  dia24Dic: { apertura: { hora: 9, minuto: 15 }, cierre: { hora: 13, minuto: 0 } },
} as const;

const MINUTOS_POR_HORA = 60;
const MS_POR_HORA = 60 * 60 * 1000;
const DIAS_POR_SEMANA = 7;
const MARZO = 2;
const NOVIEMBRE = 10;
const DICIEMBRE = 11;
const CAMBIO_MARZO_UTC = 7;
const CAMBIO_NOVIEMBRE_UTC = 6;
/** Mediodía en Nueva York cae a las 17:00 o 16:00 UTC; las 18:00 UTC quedan dentro de la rueda en todo el año. */
const HORA_UTC_DE_REFERENCIA = 18;

/** Minutos desde la medianoche de Colombia: ya restada la hora de diferencia con Nueva York en verano. */
export interface HorarioDelDia {
  readonly preparacion: number | null;
  readonly apertura: number;
  readonly finContinuo: number;
  readonly finSubasta: number | null;
}

const minutos = (h: HoraMinuto): number => h.hora * MINUTOS_POR_HORA + h.minuto;

/** Día del mes del primer domingo de un mes. */
function primerDomingo(anio: number, mes: number): number {
  const diaSemana = new Date(Date.UTC(anio, mes, 1)).getUTCDay();
  return 1 + ((DIAS_POR_SEMANA - diaSemana) % DIAS_POR_SEMANA);
}

/** Segundo domingo de marzo, 07:00 UTC (las 2:00 de Nueva York en invierno). */
export const inicioVeranoEeuu = (anio: number): Date => new Date(Date.UTC(anio, MARZO, primerDomingo(anio, MARZO) + DIAS_POR_SEMANA, CAMBIO_MARZO_UTC));

/** Primer domingo de noviembre, 06:00 UTC (las 2:00 de Nueva York en verano). */
export const finVeranoEeuu = (anio: number): Date => new Date(Date.UTC(anio, NOVIEMBRE, primerDomingo(anio, NOVIEMBRE), CAMBIO_NOVIEMBRE_UTC));

export function esHorarioVeranoEeuu(instante: Date): boolean {
  const anio = instante.getUTCFullYear();
  return instante.getTime() >= inicioVeranoEeuu(anio).getTime() && instante.getTime() < finVeranoEeuu(anio).getTime();
}

/** ¿Rige el horario de verano de EE. UU. durante la rueda de ese día? `dia` es la fecha a medianoche UTC. */
export const veranoEeuuEnDia = (dia: Date): boolean => esHorarioVeranoEeuu(new Date(dia.getTime() + HORA_UTC_DE_REFERENCIA * MS_POR_HORA));

export function horarioDelDia(dia: Date): HorarioDelDia {
  if (dia.getUTCMonth() === DICIEMBRE && dia.getUTCDate() === 24) {
    return { preparacion: null, apertura: minutos(HORARIO_BVC.dia24Dic.apertura), finContinuo: minutos(HORARIO_BVC.dia24Dic.cierre), finSubasta: null };
  }
  const desfase = veranoEeuuEnDia(dia) ? MINUTOS_POR_HORA : 0;
  return {
    preparacion: minutos(HORARIO_BVC.preparacion) - desfase,
    apertura: minutos(HORARIO_BVC.apertura) - desfase,
    finContinuo: minutos(HORARIO_BVC.finContinuo) - desfase,
    finSubasta: minutos(HORARIO_BVC.finSubasta) - desfase,
  };
}
