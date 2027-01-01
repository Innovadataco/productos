/** Cómo va la lectura de X, en los términos del contrato. Puro: los datos y la hora llegan de fuera. */
import { finDelDiaUtc } from "@/gasto/freno";
import type { Detenido, GastoParaPantalla } from "@/gasto/pantalla";
import type { MotivoPausa as MotivoGuardado } from "@/gasto/pausa";
import type { LecturaAhora, MotivoPausa } from "@/pantallas/contrato/ahora";
import { momentoDe } from "./tiempo";
import { lecturaVigente } from "./vigencia";

const MINUTO_MS = 60_000;
/** Intervalos sin leer antes de decir que va atrasada. */
const INTERVALOS_DE_GRACIA = 3;

export interface DatosDeLecturaAhora {
  readonly ahora: Date;
  readonly zona: string;
  readonly conectada: boolean;
  /** El inicio de la última lectura de menciones que terminó; `null` si no ha terminado ninguna. */
  readonly ultimaEn: Date | null;
  readonly intervaloMin: number;
  readonly ventanaMin: number;
  readonly gasto: Pick<GastoParaPantalla, "detenido" | "ciclo" | "pausa" | "frenoPuesto" | "modo">;
  /** El tope no alcanza ni para la lectura más pequeña: el ciclo siguiente no lo arregla. */
  readonly topeSinRemedio?: boolean;
}

/** Si coinciden varios, manda el que va antes (plan, C8). */
const ORDEN: readonly MotivoPausa[] = [
  "x_sin_permiso", "x_sin_creditos", "falta_configurar", "tope_de_gasto", "x_pide_esperar", "x_no_responde",
];

const DE_LO_GUARDADO: Readonly<Record<MotivoGuardado, MotivoPausa>> = {
  sin_permiso: "x_sin_permiso",
  sin_creditos: "x_sin_creditos",
  limite: "x_pide_esperar",
  caida: "x_no_responde",
  respuesta_invalida: "x_no_responde",
  rechazo: "x_no_responde",
  interno: "x_no_responde",
};
const DE_LO_DETENIDO: Readonly<Record<Detenido, MotivoPausa>> = {
  sin_dia_de_ciclo: "falta_configurar",
  sin_gasto_previo: "falta_configurar",
  tope: "tope_de_gasto",
  reloj_atrasado: "x_no_responde",
};
/** Los arregla una persona, no el tiempo: no se promete una hora. */
const SIN_HORA: ReadonlySet<MotivoPausa> = new Set(["x_sin_permiso", "x_sin_creditos"]);

interface Pausa {
  readonly motivo: MotivoPausa;
  readonly hasta: Date | null;
}

function porFallaDeX({ pausa, modo }: DatosDeLecturaAhora["gasto"], ahora: Date): Pausa | null {
  if (!pausa.motivo) return null;
  const motivo = DE_LO_GUARDADO[pausa.motivo];
  if (pausa.hasta && pausa.hasta > ahora) return { motivo, hasta: SIN_HORA.has(motivo) ? null : pausa.hasta };
  // Vencida la espera por fallas toca una prueba, que no pone la lectura al día: sigue en pausa.
  return modo.modo === "sondeo" ? { motivo, hasta: null } : null;
}

function pausaDe(d: DatosDeLecturaAhora): Pausa | null {
  const { detenido, ciclo, frenoPuesto } = d.gasto;
  const finDelTope = d.topeSinRemedio ? null : (ciclo?.fin ?? null);
  const candidatas = [
    porFallaDeX(d.gasto, d.ahora),
    detenido && { motivo: DE_LO_DETENIDO[detenido], hasta: detenido === "tope" ? finDelTope : null },
    frenoPuesto ? { motivo: "tope_de_gasto" as const, hasta: new Date(finDelDiaUtc(d.ahora)) } : null,
  ].filter((p) => p !== null);
  return candidatas.toSorted((a, b) => ORDEN.indexOf(a.motivo) - ORDEN.indexOf(b.motivo))[0] ?? null;
}

export function lecturaDe(d: DatosDeLecturaAhora): LecturaAhora {
  const momento = (en: Date | null) => en && momentoDe(en, d.ahora, d.zona);
  const ultima = momento(d.ultimaEn);
  if (!d.conectada) return { tipo: "sin_conectar", ultima };
  const pausa = pausaDe(d);
  if (pausa) return { tipo: "en_pausa", motivo: pausa.motivo, ultima, hasta: momento(pausa.hasta) };
  if (!ultima || !d.ultimaEn) return { tipo: "primera_lectura" };
  // `lecturaVigente` la acorta si el intervalo es largo o la ventana, corta.
  const graciaMin = INTERVALOS_DE_GRACIA * d.intervaloMin;
  const sinLeerMs = d.ahora.getTime() - d.ultimaEn.getTime();
  return lecturaVigente(d, { tipo: sinLeerMs > graciaMin * MINUTO_MS ? "atrasada" : "al_dia", ultima });
}
