/** Máquina de la pausa de lectura: funciones puras, sin reloj ni base. */

export type MotivoPausa = "caida" | "respuesta_invalida" | "rechazo" | "limite" | "sin_creditos" | "sin_permiso";

export interface EstadoPausa {
  readonly fallas: number;
  readonly hasta: Date | null;
  readonly motivo: MotivoPausa | null;
}

export interface AjustesPausa {
  /** Fallas seguidas que abren la pausa. */
  readonly fallas: number;
  readonly inicialMin: number;
  readonly maximaMin: number;
}

export type Evento =
  | { readonly tipo: "ciclo_bueno" }
  | { readonly tipo: "falla"; readonly motivo: "caida" | "respuesta_invalida" | "rechazo" }
  | { readonly tipo: "espera"; readonly motivo: "limite" | "sin_creditos" | "sin_permiso"; readonly hasta: Date }
  | { readonly tipo: "neutro" };

const MAXIMO_DE_FALLAS = 1_000;
const MS_POR_MINUTO = 60_000;

function milisegundos(fecha: Date): number {
  const ms = fecha.getTime();
  if (Number.isNaN(ms)) throw new RangeError("Fecha inválida");
  return ms;
}

function validar(a: AjustesPausa): void {
  const valores = [a.fallas, a.inicialMin, a.maximaMin];
  if (!valores.every((v) => Number.isInteger(v) && v > 0)) {
    throw new RangeError("Los ajustes de la pausa deben ser enteros mayores que cero");
  }
  if (a.inicialMin > a.maximaMin) throw new RangeError("La pausa inicial no puede pasar de la máxima");
}

/** Copia la fecha: congelar el estado no impide cambiar un `Date`. */
function crear(fallas: number, hasta: Date | null, motivo: MotivoPausa | null): EstadoPausa {
  return Object.freeze({ fallas, hasta: hasta && new Date(hasta.getTime()), motivo });
}

/** Deja la pausa que termine más tarde, entre la vigente y la nueva; las vencidas se descartan. */
function pausar(e: EstadoPausa, fallas: number, finNuevo: number, motivo: MotivoPausa, ahora: number): EstadoPausa {
  const finVigente = e.hasta?.getTime() ?? 0;
  if (finVigente > ahora && finVigente > finNuevo) return crear(fallas, e.hasta, e.motivo);
  if (finNuevo > ahora) return crear(fallas, new Date(finNuevo), motivo);
  return crear(fallas, null, null);
}

export function siguientePausa(e: EstadoPausa, ev: Evento, ahora: Date, a: AjustesPausa): EstadoPausa {
  validar(a);
  const desde = milisegundos(ahora);
  switch (ev.tipo) {
    case "ciclo_bueno":
      return crear(0, null, null);
    case "neutro":
      return crear(e.fallas, e.hasta, e.motivo);
    case "espera": {
      const fin = Math.min(milisegundos(ev.hasta), desde + a.maximaMin * MS_POR_MINUTO);
      return pausar(e, e.fallas, fin, ev.motivo, desde);
    }
    case "falla": {
      const fallas = Math.min(e.fallas + 1, MAXIMO_DE_FALLAS);
      // Bajo el umbral no hay espera nueva: un fin igual a «ahora» no crea pausa.
      const minutos = fallas < a.fallas ? 0 : Math.min(a.inicialMin * 2 ** (fallas - a.fallas), a.maximaMin);
      return pausar(e, fallas, desde + minutos * MS_POR_MINUTO, ev.motivo, desde);
    }
  }
}

/** Exactamente en `hasta` ya se puede leer. */
export function puedeLeer(e: EstadoPausa, ahora: Date): boolean {
  const desde = milisegundos(ahora);
  return e.hasta === null || desde >= e.hasta.getTime();
}
