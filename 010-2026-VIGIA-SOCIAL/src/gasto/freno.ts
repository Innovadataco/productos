/** Freno diario al gasto dudoso y modo de lectura: funciones puras. El día es UTC. */
import { esperaMin, puedeLeer, validarPausa, type AjustesPausa, type EstadoPausa, type MotivoPausa } from "./pausa";

/** Cuándo toca el siguiente sondeo de un día frenado. */
export interface EstadoFreno {
  readonly dia: string;
  readonly sondeos: number;
  readonly proximo: Date;
}

export interface EstadoCiclo {
  readonly pausa: EstadoPausa;
  readonly freno: EstadoFreno | null;
}

export interface AjustesModo {
  readonly pausa: AjustesPausa;
  readonly limiteDudosoMicroUsd: number;
}

export interface Modo {
  readonly modo: "normal" | "sondeo" | "esperar";
  readonly motivo: MotivoPausa | "freno" | null;
  /**
   * Cuándo deja de valer `motivo`. Con freno, la medianoche UTC siguiente. Con pausa, su fin: ahí toca sondeo
   * (si es por fallas) o lectura normal. `null` si ya acabó o no hay motivo.
   */
  readonly hasta: Date | null;
  /** La próxima lectura de prueba. `null` si toca ya (modo «sondeo»), si no toca o si el freno no deja más hoy. */
  readonly proximoSondeo: Date | null;
}

export function validarModo(a: AjustesModo): void {
  validarPausa(a.pausa);
  validarLimite(a.limiteDudosoMicroUsd);
}

function validarLimite(limiteMicroUsd: number): void {
  if (!Number.isInteger(limiteMicroUsd) || limiteMicroUsd <= 0) {
    throw new RangeError("El límite dudoso debe ser un entero mayor que cero");
  }
}

export function frenado(dudosoMicroUsd: number, limiteMicroUsd: number): boolean {
  validarLimite(limiteMicroUsd);
  return dudosoMicroUsd >= limiteMicroUsd;
}

const diaUtc = (fecha: Date): string => fecha.toISOString().slice(0, 10);

function crear(dia: string, sondeos: number, ahora: Date, a: AjustesPausa): EstadoFreno {
  const proximo = new Date(ahora.getTime() + esperaMin(sondeos, a) * 60_000);
  return Object.freeze({ dia, sondeos, proximo });
}

/** El freno de hoy tal como está o, si aún no hay, con el primer sondeo tras la espera inicial. */
export function alTocarFreno(freno: EstadoFreno | null, ahora: Date, a: AjustesPausa): EstadoFreno {
  validarPausa(a);
  return freno?.dia === diaUtc(ahora) ? freno : crear(diaUtc(ahora), 0, ahora, a);
}

export function trasSondeo(freno: EstadoFreno | null, ahora: Date, a: AjustesPausa): EstadoFreno {
  const hoy = alTocarFreno(freno, ahora, a);
  return crear(hoy.dia, hoy.sondeos + 1, ahora, a);
}

/** La medianoche UTC en que se suelta el freno. */
export const finDelDiaUtc = (ahora: Date): number =>
  Date.UTC(ahora.getUTCFullYear(), ahora.getUTCMonth(), ahora.getUTCDate() + 1);

const modoCon = (
  modo: Modo["modo"],
  motivo: Modo["motivo"],
  hasta: Date | null = null,
  proximoSondeo: Date | null = null,
): Modo => Object.freeze({ modo, motivo, hasta, proximoSondeo });

/**
 * Ninguna espera legítima acaba a más de la máxima desde que se guardó: `siguientePausa` recorta ahí también el
 * `volverEn` de X (que en src/x no tiene tope) y la espera de la cuenta. Lo que pase de eso viene de un reloj
 * adelantado. Hay que guardar lo recortado; si no, el recorte se corre con la hora.
 */
export function recortar(e: EstadoCiclo, ahora: Date, a: AjustesPausa): EstadoCiclo {
  const tope = new Date(ahora.getTime() + a.maximaMin * 60_000);
  const { hasta } = e.pausa;
  const pausa = hasta && hasta > tope ? Object.freeze({ ...e.pausa, hasta: tope }) : e.pausa;
  const freno = e.freno && e.freno.proximo > tope ? Object.freeze({ ...e.freno, proximo: tope }) : e.freno;
  return Object.freeze({ pausa, freno });
}

/** Con freno solo sondeos, y ninguno antes de que acabe la pausa. */
function modoFrenado(e: EstadoCiclo, finPausa: number, ahora: Date, a: AjustesPausa): Modo {
  const medianoche = finDelDiaUtc(ahora);
  const toca = Math.max(alTocarFreno(e.freno, ahora, a).proximo.getTime(), finPausa);
  const hasta = new Date(medianoche);
  if (toca <= ahora.getTime()) return modoCon("sondeo", "freno", hasta);
  return modoCon("esperar", "freno", hasta, toca < medianoche ? new Date(toca) : null);
}

/** Junta pausa y freno. Una pausa que pasa de la medianoche manda sobre el freno. */
export function modoDe(estado: EstadoCiclo, dudosoMicroUsd: number, ahora: Date, a: AjustesModo): Modo {
  validarPausa(a.pausa);
  const e = recortar(estado, ahora, a.pausa);
  const conFreno = frenado(dudosoMicroUsd, a.limiteDudosoMicroUsd);
  const libre = puedeLeer(e.pausa, ahora);
  const finPausa = libre ? 0 : (e.pausa.hasta?.getTime() ?? 0);
  if (conFreno && finPausa < finDelDiaUtc(ahora)) return modoFrenado(e, finPausa, ahora, a.pausa);
  const porFallas = e.pausa.fallas >= a.pausa.fallas;
  if (!libre) {
    const fin = new Date(finPausa);
    return modoCon("esperar", e.pausa.motivo, fin, porFallas ? fin : null);
  }
  return porFallas ? modoCon("sondeo", e.pausa.motivo) : modoCon("normal", null);
}
