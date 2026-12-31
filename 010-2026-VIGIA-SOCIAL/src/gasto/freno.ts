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
  readonly hasta: Date | null;
}

export function frenado(dudosoMicroUsd: number, limiteMicroUsd: number): boolean {
  if (!Number.isInteger(limiteMicroUsd) || limiteMicroUsd <= 0) {
    throw new RangeError("El límite dudoso debe ser un entero mayor que cero");
  }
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

const inicioDelDiaSiguiente = (ahora: Date): number =>
  Date.UTC(ahora.getUTCFullYear(), ahora.getUTCMonth(), ahora.getUTCDate() + 1);

const modoCon = (modo: Modo["modo"], motivo: Modo["motivo"], hasta: Date | null = null): Modo =>
  Object.freeze({ modo, motivo, hasta });

/** Junta pausa y freno. Si los dos hacen esperar, manda el que termine más tarde. */
export function modoDe(e: EstadoCiclo, dudosoMicroUsd: number, ahora: Date, a: AjustesModo): Modo {
  validarPausa(a.pausa);
  const conFreno = frenado(dudosoMicroUsd, a.limiteDudosoMicroUsd);
  const libre = puedeLeer(e.pausa, ahora);
  const finPausa = libre ? 0 : (e.pausa.hasta?.getTime() ?? 0);
  const proximo = conFreno ? alTocarFreno(e.freno, ahora, a.pausa).proximo.getTime() : 0;
  const finFreno = Math.min(proximo, inicioDelDiaSiguiente(ahora));
  if (conFreno && finFreno > ahora.getTime() && finFreno >= finPausa) {
    return modoCon("esperar", "freno", new Date(finFreno));
  }
  if (!libre) return modoCon("esperar", e.pausa.motivo, new Date(finPausa));
  if (conFreno) return modoCon("sondeo", "freno");
  if (e.pausa.fallas >= a.pausa.fallas) return modoCon("sondeo", e.pausa.motivo);
  return modoCon("normal", null);
}
