/**
 * Contrato de la pantalla «Ahora». El estado llega por propiedades y la pantalla avisa con funciones: no consulta
 * nada. Quien lo entregue (PR 6) valida el texto del agente y revalida en el servidor la pregunta del usuario.
 */

/** La decide el código del servidor. La pantalla no la calcula ni la cambia. */
export type NivelAhora = "calma" | "alerta";

/** La pantalla todavía no muestra las horas: las usa el PR 8. */
export interface TramoHora {
  readonly id: string;
  /** Ya formateada en la zona horaria del cliente, p. ej. «10:50». */
  readonly etiqueta: string;
  readonly menciones: number;
  readonly enContra: number;
  readonly nivel: NivelAhora;
}

export interface OpcionAgente {
  /** Identifica una pregunta y no se reutiliza para otra. */
  readonly id: string;
  readonly texto: string;
}

/** De cero a tres. */
export type OpcionesAgente =
  | readonly []
  | readonly [OpcionAgente]
  | readonly [OpcionAgente, OpcionAgente]
  | readonly [OpcionAgente, OpcionAgente, OpcionAgente];

export interface MensajeAgente {
  /** Cambia con cada mensaje. */
  readonly id: string;
  /** Texto plano. Nunca HTML. No trae publicaciones citadas: esas van en la tarjeta (PR 8). */
  readonly texto: string;
  readonly nivel: NivelAhora;
  readonly opciones: OpcionesAgente;
}

/** De la más antigua a la actual; la última es «ahora». Sin horas, el estado es `sin_datos`. Las usa el PR 8. */
export type HorasDelDia = readonly [TramoHora, ...TramoHora[]];

export interface DatosAhora {
  readonly mensaje: MensajeAgente;
  readonly horas: HorasDelDia;
}

export type PreguntaAhora =
  | { readonly origen: "opcion"; readonly opcionId: string; readonly texto: string }
  | { readonly origen: "escrita"; readonly texto: string };

/** `datos` en `cargando` y en `error` de carga es lo último que se supo: la pantalla lo sigue mostrando. */
export type EstadoAhora =
  | { readonly tipo: "cargando"; readonly datos?: DatosAhora }
  | { readonly tipo: "sin_datos" }
  | { readonly tipo: "listo"; readonly datos: DatosAhora }
  | { readonly tipo: "pensando"; readonly pregunta: PreguntaAhora; readonly datos: DatosAhora }
  | { readonly tipo: "error"; readonly operacion: "cargar"; readonly datos?: DatosAhora }
  | {
      readonly tipo: "error";
      readonly operacion: "preguntar";
      readonly pregunta: PreguntaAhora;
      readonly datos: DatosAhora;
    };

/**
 * Reglas para quien entrega el estado (PR 6):
 * - `estado` se guarda (estado de React o `useMemo`): no se crea un objeto nuevo en cada pintada.
 * - Tras `onPreguntar` u `onReintentar` llega SIEMPRE otro objeto, también si falla igual. La pantalla no vuelve a
 *   llamarlas hasta recibirlo, y lo reconoce por identidad, no por contenido.
 * - `pensando` se pone en el mismo evento de `onPreguntar`, sin esperar al servidor.
 * - Se puede preguntar mientras se actualiza: una recarga de fondo no pisa ni el `pensando` ni el `error` de una pregunta.
 *   Sus `datos` sí se actualizan dentro de `pensando` y de `error`.
 * - Tras reintentar se pasa siempre por un estado intermedio (`cargando` o `pensando`), aunque vuelva a fallar.
 * - Quien recibe `onReintentar` no pinta el estado nuevo de forma síncrona dentro de la llamada (`flushSync`): callaría
 *   el aviso de que se está reintentando.
 * - El servidor repite `normalizarPregunta` (ahora/pregunta.ts) sobre la pregunta y aplica `limpiarTexto`, del mismo
 *   archivo, al texto del agente. El tope de 300 es solo de la pregunta.
 */
export interface AccionesAhora {
  readonly onPreguntar: (pregunta: PreguntaAhora) => void;
  /** Repite lo que falló: la carga o la pregunta que trae el estado. */
  readonly onReintentar: () => void;
  /** La barra la llama con la parte elegida. Con una sola parte no hay barra y no se llama. */
  readonly onCambiarParte: (parteId: string) => void;
}

export interface PropsPantallaAhora extends AccionesAhora {
  readonly estado: EstadoAhora;
}
