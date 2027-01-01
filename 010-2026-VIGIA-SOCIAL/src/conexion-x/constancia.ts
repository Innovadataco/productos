/**
 * Lo que X contestó al retirar un permiso. Que X confirme no basta: se comprueba que el acceso ya no sirve. Las
 * mismas reglas las exige un disparador en la base (0052).
 */
import type { ResultadoRetiro, RetiroDeToken } from "@/x/oauth";

export interface DichoDeToken {
  /** Cuándo X confirmó el retiro con `revoked: true`. `null`: no lo ha confirmado, o dejó de valer. */
  readonly en: Date | null;
  /** El último estado HTTP. */
  readonly estado: number | null;
  /** El nombre del último error, nunca su descripción. */
  readonly error: string | null;
}

export interface Constancia {
  readonly renovacion: DichoDeToken;
  readonly acceso: DichoDeToken;
  /** La última comprobación. Con `en` y sin `estado`, no se supo. */
  readonly comprobacion: { readonly en: Date | null; readonly estado: number | null };
}

/** `sin_comprobar`: el acceso ya venció y solo consta la palabra de X. */
export type FinDeRetiro = "comprobado" | "sin_comprobar";

const SIN_DICHO: DichoDeToken = Object.freeze({ en: null, estado: null, error: null });
export const SIN_CONSTANCIA: Constancia = Object.freeze({
  renovacion: SIN_DICHO,
  acceso: SIN_DICHO,
  comprobacion: Object.freeze({ en: null, estado: null }),
});

const NO_ACEPTADO = 401;
/** 2xx: X aceptó el acceso que se había retirado. */
export const sirve = (estado: number | null): boolean => estado !== null && estado >= 200 && estado < 300;
const quedaDesde = (venceEn: Date, desde: Date): number => venceEn.getTime() - desde.getTime();

/** Fuera de lo que HTTP define no dice nada, y la base no lo guarda (0052). */
const codigo = (estado: number | null): number | null =>
  estado !== null && estado >= 200 && estado <= 599 ? estado : null;

/** Lo que no salió hacia X queda como estaba. */
export function trasEnviar(c: Constancia, r: ResultadoRetiro, ahora: Date): Constancia {
  const dicho = (antes: DichoDeToken, t: RetiroDeToken | undefined): DichoDeToken => {
    if (!t?.salio) return antes;
    const estado = codigo(t.estado);
    return { en: t.confirmado ? ahora : null, estado, error: estado === null ? null : t.error };
  };
  return { ...c, renovacion: dicho(c.renovacion, r.renovacion), acceso: dicho(c.acceso, r.acceso) };
}

/**
 * Si el acceso todavía sirve, lo que X confirmó no vale y hay que volver a enviar los dos. Constado que servía, solo lo
 * cambia otro 2xx o un 401: ni un fallo ni el silencio prueban que dejó de servir.
 */
export function trasComprobar(c: Constancia, estado: number | null, ahora: Date): Constancia {
  const comprobacion = { en: ahora, estado: codigo(estado) };
  if (sirve(c.comprobacion.estado) && !sirve(estado) && estado !== NO_ACEPTADO) return c;
  if (!sirve(estado)) return { ...c, comprobacion };
  return { renovacion: { ...c.renovacion, en: null }, acceso: { ...c.acceso, en: null }, comprobacion };
}

/** Un acceso a punto de vencer da 401 por sí solo: no probaría nada. */
export function puedeComprobar(c: Constancia, accesoVenceEn: Date, ahora: Date, margenMs: number): boolean {
  return c.renovacion.en !== null && c.acceso.en !== null && quedaDesde(accesoVenceEn, ahora) >= margenMs;
}

export function comprobado(c: Constancia, accesoVenceEn: Date, margenMs: number): boolean {
  const { renovacion, acceso, comprobacion } = c;
  if (!renovacion.en || !acceso.en || !comprobacion.en || comprobacion.estado !== NO_ACEPTADO) return false;
  if (comprobacion.en < renovacion.en || comprobacion.en < acceso.en) return false;
  return quedaDesde(accesoVenceEn, comprobacion.en) >= margenMs;
}

/** `null`: hay que seguir intentando. */
export function finDeRetiro(c: Constancia, accesoVenceEn: Date, ahora: Date, margenMs: number): FinDeRetiro | null {
  if (comprobado(c, accesoVenceEn, margenMs)) return "comprobado";
  return c.renovacion.en !== null && accesoVenceEn <= ahora ? "sin_comprobar" : null;
}

export interface FilaDeConstancia {
  readonly retiroRenovacionEn: Date | null;
  readonly retiroRenovacionEstado: number | null;
  readonly retiroRenovacionError: string | null;
  readonly retiroAccesoEn: Date | null;
  readonly retiroAccesoEstado: number | null;
  readonly retiroAccesoError: string | null;
  readonly retiroComprobacionEn: Date | null;
  readonly retiroComprobacionEstado: number | null;
}

export const constanciaDe = (f: FilaDeConstancia): Constancia => ({
  renovacion: { en: f.retiroRenovacionEn, estado: f.retiroRenovacionEstado, error: f.retiroRenovacionError },
  acceso: { en: f.retiroAccesoEn, estado: f.retiroAccesoEstado, error: f.retiroAccesoError },
  comprobacion: { en: f.retiroComprobacionEn, estado: f.retiroComprobacionEstado },
});

export const columnasDeConstancia = ({ renovacion, acceso, comprobacion }: Constancia) => ({
  retiro_renovacion_en: renovacion.en,
  retiro_renovacion_estado: renovacion.estado,
  retiro_renovacion_error: renovacion.error,
  retiro_acceso_en: acceso.en,
  retiro_acceso_estado: acceso.estado,
  retiro_acceso_error: acceso.error,
  retiro_comprobacion_en: comprobacion.en,
  retiro_comprobacion_estado: comprobacion.estado,
});
