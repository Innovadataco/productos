/**
 * Estado de la bolsa a partir de un instante UTC y el calendario de la BVC. Módulo puro: la hora llega por argumento.
 * Reutiliza el calendario de `@/precios/horario` (solo se importa).
 */
import { diaIso, esDiaHabil, fechaEnBogota } from "@/precios/horario";
import type { CalendarioBvc } from "@/precios/negociacion";
import { horarioDelDia } from "./horario-bvc";

export type MotivoCierre = "FIN_DE_SEMANA" | "FESTIVO" | "FUERA_DE_HORARIO";

export interface Apertura {
  /** Fecha de Colombia a medianoche UTC. */
  readonly dia: Date;
  readonly minutosCot: number;
  readonly instante: Date;
}

interface Banderas {
  /** El año no tiene festivos sembrados o la lectura del calendario cayó. */
  readonly calendarioSinAnio: boolean;
  /** 31 de diciembre hábil: el horario de ese día está por verificar. */
  readonly dia31Dic: boolean;
}

export type EstadoBolsa = Banderas &
  (
    | { readonly tipo: "ABIERTA"; readonly cierraEn: Date; readonly minutosFaltan: number; readonly faltanMs: number }
    | { readonly tipo: "SUBASTA"; readonly terminaHacia: Date }
    | { readonly tipo: "PREPARACION"; readonly abreEn: Date; readonly minutosFaltan: number }
    | { readonly tipo: "CERRADA"; readonly motivo: MotivoCierre; readonly abre: Apertura | null }
  );

const MS_POR_MINUTO = 60_000;
const MS_POR_DIA = 24 * 60 * MS_POR_MINUTO;
const DESFASE_COT_MS = 5 * 60 * MS_POR_MINUTO;
const DIAS_DE_BUSQUEDA = 14;
const DIA_SEMANA_DOMINGO = 0;
const DIA_SEMANA_SABADO = 6;
const DICIEMBRE = 11;
const FIN_DE_ANIO = 31;

const instanteDe = (dia: Date, minutosCot: number): Date => new Date(dia.getTime() + DESFASE_COT_MS + minutosCot * MS_POR_MINUTO);

/** Primer día hábil después de `dia`, hasta 14 días, con el horario de ESE día. */
function proximaApertura(dia: Date, noHabiles: ReadonlySet<string>): Apertura | null {
  for (let k = 1; k <= DIAS_DE_BUSQUEDA; k += 1) {
    const candidato = new Date(dia.getTime() + k * MS_POR_DIA);
    if (!esDiaHabil(candidato, noHabiles)) continue;
    const { apertura } = horarioDelDia(candidato);
    return { dia: candidato, minutosCot: apertura, instante: instanteDe(candidato, apertura) };
  }
  return null;
}

function motivoDeDiaSinRueda(hoy: Date, noHabiles: ReadonlySet<string>): MotivoCierre {
  const diaSemana = hoy.getUTCDay();
  if (diaSemana === DIA_SEMANA_DOMINGO || diaSemana === DIA_SEMANA_SABADO) return "FIN_DE_SEMANA";
  return noHabiles.has(diaIso(hoy)) ? "FESTIVO" : "FUERA_DE_HORARIO";
}

export function estadoBolsa(ahoraUtc: Date, calendario: CalendarioBvc): EstadoBolsa {
  const hoy = fechaEnBogota(ahoraUtc);
  const habil = esDiaHabil(hoy, calendario.noHabiles);
  const banderas: Banderas = {
    calendarioSinAnio: calendario.respaldo === true || !calendario.aniosCubiertos.has(hoy.getUTCFullYear()),
    dia31Dic: habil && hoy.getUTCMonth() === DICIEMBRE && hoy.getUTCDate() === FIN_DE_ANIO,
  };
  if (!habil) {
    return { ...banderas, tipo: "CERRADA", motivo: motivoDeDiaSinRueda(hoy, calendario.noHabiles), abre: proximaApertura(hoy, calendario.noHabiles) };
  }
  const horario = horarioDelDia(hoy);
  const ms = ahoraUtc.getTime() - (hoy.getTime() + DESFASE_COT_MS);
  const antesDeTodo = (horario.preparacion ?? horario.apertura) * MS_POR_MINUTO;
  if (ms < antesDeTodo) {
    const abre: Apertura = { dia: hoy, minutosCot: horario.apertura, instante: instanteDe(hoy, horario.apertura) };
    return { ...banderas, tipo: "CERRADA", motivo: "FUERA_DE_HORARIO", abre };
  }
  if (ms < horario.apertura * MS_POR_MINUTO) {
    const abreEn = instanteDe(hoy, horario.apertura);
    return { ...banderas, tipo: "PREPARACION", abreEn, minutosFaltan: Math.ceil((abreEn.getTime() - ahoraUtc.getTime()) / MS_POR_MINUTO) };
  }
  if (ms < horario.finContinuo * MS_POR_MINUTO) {
    const cierraEn = instanteDe(hoy, horario.finContinuo);
    const faltanMs = cierraEn.getTime() - ahoraUtc.getTime();
    return { ...banderas, tipo: "ABIERTA", cierraEn, faltanMs, minutosFaltan: Math.ceil(faltanMs / MS_POR_MINUTO) };
  }
  if (horario.finSubasta !== null && ms < horario.finSubasta * MS_POR_MINUTO) {
    return { ...banderas, tipo: "SUBASTA", terminaHacia: instanteDe(hoy, horario.finSubasta) };
  }
  return { ...banderas, tipo: "CERRADA", motivo: "FUERA_DE_HORARIO", abre: proximaApertura(hoy, calendario.noHabiles) };
}
