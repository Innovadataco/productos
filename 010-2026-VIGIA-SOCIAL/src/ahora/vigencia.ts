/** Hasta cuándo vale lo leído. Nivel, frase y respuestas pasan por aquí: no dependen de quién arme la lectura. */
import type { LecturaAhora } from "@/pantallas/contrato/ahora";
import type { Resumen } from "./resumen";

const MINUTO_MS = 60_000;
/** Con la última lectura más vieja que esto, o que la ventana de alerta, nada está «al día» (contrato v0.8, §7, 10). */
const AL_DIA_MAXIMO_MIN = 30;

type Cuando = Pick<Resumen, "ahora" | "ventanaMin">;

/** `null`: no ha terminado ninguna lectura. */
export function minutosSinLeer({ ahora }: Pick<Cuando, "ahora">, lectura: LecturaAhora): number | null {
  if (lectura.tipo === "primera_lectura" || !lectura.ultima) return null;
  return (ahora.getTime() - Date.parse(lectura.ultima.iso)) / MINUTO_MS;
}

/** La misma lectura, o «atrasada» si llega como «al día» y ya no lo está. */
export function lecturaVigente(r: Cuando, lectura: LecturaAhora): LecturaAhora {
  if (lectura.tipo !== "al_dia") return lectura;
  const minutos = minutosSinLeer(r, lectura);
  // Con una hora ilegible (NaN) la comparación es falsa: tampoco está al día.
  const alDia = minutos !== null && minutos <= Math.min(AL_DIA_MAXIMO_MIN, r.ventanaMin);
  return alDia ? lectura : { tipo: "atrasada", ultima: lectura.ultima };
}
