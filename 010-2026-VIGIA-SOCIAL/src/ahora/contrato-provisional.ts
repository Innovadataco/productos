/**
 * PROVISIONAL: copia local del contrato ampliado (contrato 6a–6b v0.5, §2). Se borra cuando la línea 2 suba los tipos a
 * `@/pantallas/contrato/ahora`, y `src/ahora/` pasa a importarlos de allá. Lo que no cambia se toma ya de allá.
 */
import type { NivelAhora, OpcionesAgente, PreguntaAhora, TramoHora as TramoHoraActual } from "@/pantallas/contrato/ahora";

export type { NivelAhora, OpcionAgente, OpcionesAgente, PreguntaAhora } from "@/pantallas/contrato/ahora";

/** `iso` para la máquina; `etiqueta` ya escrita en la zona del cliente. */
export interface Momento {
  readonly iso: string;
  readonly etiqueta: string;
}

export type MotivoPausa =
  | "x_no_responde"
  | "x_pide_esperar"
  | "x_sin_permiso"
  | "x_sin_creditos"
  | "tope_de_gasto"
  | "falta_configurar";

export type LecturaAhora =
  | { readonly tipo: "al_dia"; readonly ultima: Momento }
  | { readonly tipo: "atrasada"; readonly ultima: Momento }
  | {
      readonly tipo: "en_pausa";
      readonly motivo: MotivoPausa;
      readonly ultima: Momento | null;
      readonly hasta: Momento | null;
    }
  | { readonly tipo: "primera_lectura" }
  | { readonly tipo: "sin_conectar"; readonly ultima: Momento | null };

export type MotivoSinAnalizar = "en_cola" | "modelo_no_responde" | "falta_configurar";

export interface PendientesAhora {
  readonly sinAnalizar: {
    readonly cantidad: number;
    readonly desde: Momento;
    readonly motivo: MotivoSinAnalizar;
  } | null;
  readonly porRevisar: number;
  readonly vencidas: number;
}

export interface RespuestaAhora {
  readonly id: string;
  readonly pregunta: PreguntaAhora;
  readonly texto: string;
  readonly calculada: Momento;
}

export interface MensajeAgente {
  readonly id: string;
  readonly texto: string;
  readonly nivel: NivelAhora | null;
  readonly opciones: OpcionesAgente;
}

export interface TramoHora extends Omit<TramoHoraActual, "nivel"> {
  readonly nivel: NivelAhora | null;
  readonly sinAnalizar: number;
}

export type HorasDelDia = readonly [TramoHora, ...TramoHora[]];

export interface DatosAhora {
  readonly mensaje: MensajeAgente;
  readonly horas: HorasDelDia;
  readonly lectura: LecturaAhora;
  readonly pendientes: PendientesAhora;
}

export type EstadoAhora =
  | { readonly tipo: "sin_datos"; readonly lectura: LecturaAhora }
  | { readonly tipo: "listo"; readonly datos: DatosAhora; readonly respuesta?: RespuestaAhora }
  | { readonly tipo: "cargando"; readonly datos?: DatosAhora; readonly respuesta?: RespuestaAhora }
  | { readonly tipo: "pensando"; readonly pregunta: PreguntaAhora; readonly datos: DatosAhora }
  | {
      readonly tipo: "error";
      readonly operacion: "cargar";
      readonly datos?: DatosAhora;
      readonly respuesta?: RespuestaAhora;
    }
  | {
      readonly tipo: "error";
      readonly operacion: "preguntar";
      readonly pregunta: PreguntaAhora;
      readonly datos: DatosAhora;
    };
