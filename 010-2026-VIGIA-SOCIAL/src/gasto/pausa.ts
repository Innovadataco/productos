/** Máquina de la pausa de lectura: funciones puras, sin reloj ni base. */

/** Es también la lista del CHECK de `x_estado` (migración 0041). */
export const MOTIVOS_DE_PAUSA = Object.freeze([
  "caida",
  "respuesta_invalida",
  "rechazo",
  "interno",
  "limite",
  "sin_creditos",
  "sin_permiso",
] as const);

export type MotivoPausa = (typeof MOTIVOS_DE_PAUSA)[number];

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
  | { readonly tipo: "falla"; readonly motivo: "caida" | "respuesta_invalida" | "rechazo" | "interno" }
  | { readonly tipo: "espera"; readonly motivo: "limite" | "sin_creditos" | "sin_permiso"; readonly hasta: Date }
  | { readonly tipo: "neutro" };

const MAXIMO_DE_FALLAS = 1_000;
const MS_POR_MINUTO = 60_000;

function milisegundos(fecha: Date): number {
  const ms = fecha.getTime();
  if (Number.isNaN(ms)) throw new RangeError("Fecha inválida");
  return ms;
}

export function validarPausa(a: AjustesPausa): void {
  const valores = [a.fallas, a.inicialMin, a.maximaMin];
  if (!valores.every((v) => Number.isInteger(v) && v > 0)) {
    throw new RangeError("Los ajustes de la pausa deben ser enteros mayores que cero");
  }
  if (a.fallas > MAXIMO_DE_FALLAS) throw new RangeError("La pausa pide más fallas de las que se cuentan");
  if (a.inicialMin > a.maximaMin) throw new RangeError("La pausa inicial no puede pasar de la máxima");
}

/** Minutos de la espera número `n`, desde 0: la inicial, el doble cada vez y como mucho la máxima. */
export function esperaMin(n: number, a: AjustesPausa): number {
  return Math.min(a.inicialMin * 2 ** n, a.maximaMin);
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
  validarPausa(a);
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
      const minutos = fallas < a.fallas ? 0 : esperaMin(fallas - a.fallas, a);
      return pausar(e, fallas, desde + minutos * MS_POR_MINUTO, ev.motivo, desde);
    }
  }
}

/** Exactamente en `hasta` ya se puede leer. */
export function puedeLeer(e: EstadoPausa, ahora: Date): boolean {
  const desde = milisegundos(ahora);
  return e.hasta === null || desde >= e.hasta.getTime();
}
