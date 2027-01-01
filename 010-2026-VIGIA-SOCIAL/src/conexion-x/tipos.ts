/** Estados, roles, plazos y lo que cualquiera puede ver de una autorización (nunca el permiso). */
import type { MotivoX } from "./contrato";

export const ESTADOS_FILA = Object.freeze([
  "canjeando",
  "identificando",
  "por_confirmar",
  "vigente",
  "por_retirar",
  "cerrada",
] as const);
export type EstadoFila = (typeof ESTADOS_FILA)[number];

export const ROLES_X = Object.freeze(["web", "agente", "migrador"] as const);
export type RolX = (typeof ROLES_X)[number];

export interface CuentaX {
  /** Id numérico de X. */
  readonly id: string;
  readonly usuario: string;
  readonly nombre: string;
}

export interface FilaVisible {
  readonly id: string;
  readonly estado: EstadoFila;
  readonly motivo: MotivoX | null;
  readonly iniciadaPor: string;
  readonly creadaEn: Date;
  /** Solo en `canjeando`, `identificando` y `por_confirmar`. */
  readonly venceEn: Date | null;
  readonly confirmadaEn: Date | null;
  readonly cuenta: CuentaX | null;
  /** De cualquier fila del cliente, no solo de esta. */
  readonly revisarEnX: boolean;
}

/** Plazos y topes. Son de seguridad, no por cliente. */
export interface AjustesConexion {
  readonly intentoMs: number;
  readonly canjeMs: number;
  readonly identificarMs: number;
  readonly confirmarMs: number;
  readonly turnoMs: number;
  /** Lo más que la lectura espera a la pieza del permiso: menos que su turno. */
  readonly plazoPiezaMs: number;
  /** Con menos vida que esta, el acceso se renueva. */
  readonly margenRenovacionMs: number;
  /** Espera tras una renovación que X no llegó a gastar. */
  readonly esperaRenovacionMs: number;
  /** Tope de la espera, que crece con cada rechazo seguido. */
  readonly esperaRenovacionMaxMs: number;
  /** Antes del único reintento de una renovación incierta: un corte corto no debe gastarlo. */
  readonly esperaReintentoMs: number;
  readonly esperaIdentificacionMs: number;
  readonly intentosIdentificar: number;
  readonly canjesPorHora: number;
  readonly esperaRetiroMinMs: number;
  readonly esperaRetiroMaxMs: number;
  /** Pasado esto desde que se pidió, se deja de intentar y queda «revisar en X». */
  readonly abandonoRetiroMs: number;
  /** Lo que tiene que quedarle al acceso para que un 401 pruebe el retiro. El disparador (0052) exige lo mismo. */
  readonly margenComprobacionMs: number;
  /** Entre la confirmación de X y la comprobación. */
  readonly esperaComprobacionMs: number;
}

const MINUTO = 60_000;

export const AJUSTES_CONEXION: AjustesConexion = Object.freeze({
  intentoMs: 10 * MINUTO,
  canjeMs: 5 * MINUTO,
  identificarMs: 10 * MINUTO,
  confirmarMs: 10 * MINUTO,
  turnoMs: 5 * MINUTO,
  plazoPiezaMs: MINUTO,
  // Cubre la espera del reintento y deja holgura: un corte de X de 25 minutos no desconecta.
  margenRenovacionMs: 60 * MINUTO,
  esperaRenovacionMs: MINUTO,
  esperaRenovacionMaxMs: 6 * 60 * MINUTO,
  esperaReintentoMs: 30 * MINUTO,
  esperaIdentificacionMs: MINUTO,
  intentosIdentificar: 3,
  canjesPorHora: 10,
  esperaRetiroMinMs: MINUTO,
  esperaRetiroMaxMs: 6 * 60 * MINUTO,
  abandonoRetiroMs: 7 * 24 * 60 * MINUTO,
  margenComprobacionMs: 5 * MINUTO,
  esperaComprobacionMs: 3_000,
});
