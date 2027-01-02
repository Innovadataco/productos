/**
 * Contrato de la pantalla «Ahora». El estado llega por propiedades y la pantalla avisa con funciones: no consulta
 * nada. Quien lo entregue (PR 6) valida el texto del agente y revalida en el servidor la pregunta del usuario.
 */

/**
 * La decide el código del servidor. La pantalla no la calcula ni la cambia. Donde un nivel es `null`, es «no puedo
 * decirlo»: «calma» solo si la lectura está al día y no habría alerta aunque todo lo que falta por analizar o revisar
 * fuera en contra; «alerta» siempre que lo ya analizado alcance, aunque la lectura esté en pausa, atrasada o sin
 * conectar. Sin lecturas nuevas se apaga sola, como mucho 60 minutos después de la última, y pasa a `null`, nunca a
 * «calma».
 *
 * «En la última hora» son los últimos 60 minutos, no el tramo de reloj: vale para el nivel, la frase y «subieron». Con
 * otra ventana, la frase dice la duración real.
 */
export type NivelAhora = "calma" | "alerta";

/** La pantalla todavía no muestra las horas: las usa el PR 8. */
export interface TramoHora {
  readonly id: string;
  /** Ya formateada en la zona horaria del cliente, p. ej. «10:50». */
  readonly etiqueta: string;
  /** Todas las recibidas. */
  readonly menciones: number;
  /** Solo las analizadas en contra. */
  readonly enContra: number;
  readonly sinAnalizar: number;
  /** El de este tramo de reloj. En el último puede no coincidir con el del mensaje: manda el del mensaje. */
  readonly nivel: NivelAhora | null;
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
  /**
   * Texto plano. Nunca HTML. No trae publicaciones citadas: esas van en la tarjeta (PR 8). Dice «subieron» solo si los
   * 60 minutos anteriores tuvieron menos cuentas en contra, y nombra las de gravedad alta de hoy, con su hora, aunque
   * ya no sean de la última hora. La frase de alerta cuenta cuentas y `enContra` cuenta menciones: cada texto nombra su
   * unidad. Si la lectura no está al día, empieza por «Hasta las …» y no dice «subieron». La alerta con una lectura a
   * medias dice primero las cuentas y después «Desde las … tengo solo una parte».
   */
  readonly texto: string;
  readonly nivel: NivelAhora | null;
  readonly opciones: OpcionesAgente;
}

/** Por tramo de reloj, como hora-pico: de la medianoche del cliente a «ahora», con ceros donde no hubo nada. PR 8. */
export type HorasDelDia = readonly [TramoHora, ...TramoHora[]];

/** `iso` para la máquina; `etiqueta` ya escrita en la zona del cliente, p. ej. «10:50» o «ayer, 22:15». */
export interface Momento {
  readonly iso: string;
  readonly etiqueta: string;
}

/** Lista cerrada. El texto de cada motivo lo pone la pantalla, no el agente. */
export type MotivoPausa =
  | "x_no_responde" // Caída, respuesta que no se entiende o falla propia.
  | "x_pide_esperar" // Límite de X.
  | "x_sin_permiso" // Hay que conectar la cuenta otra vez.
  | "x_sin_creditos"
  | "tope_de_gasto" // Tope del ciclo o freno del día.
  | "falta_configurar"; // Día de ciclo o gasto previo sin registrar.

/** Los textos los pone la pantalla. */
export type LecturaAhora =
  | { readonly tipo: "al_dia"; readonly ultima: Momento }
  /** Nadie dijo «pausa», pero no se lee hace más de tres intervalos o de 30 minutos: p. ej., el agente está detenido. */
  | { readonly tipo: "atrasada"; readonly ultima: Momento }
  | {
      readonly tipo: "en_pausa";
      readonly motivo: MotivoPausa;
      readonly ultima: Momento | null;
      readonly hasta: Momento | null;
    }
  /** Cuenta conectada, aún sin terminar la primera. */
  | { readonly tipo: "primera_lectura" }
  | { readonly tipo: "sin_conectar"; readonly ultima: Momento | null };

/** `falta_configurar`: IDC no ha cargado los nombres o los temas del cliente; hasta entonces no se clasifica nada. */
export type MotivoSinAnalizar = "en_cola" | "modelo_no_responde" | "falta_configurar";

/** Cifras sin autor, cuenta, texto ni id de publicación. */
export interface PendientesAhora {
  /** `null` si no falta ninguna. `desde`: cuándo llegó la más vieja de las que faltan. */
  readonly sinAnalizar: {
    readonly cantidad: number;
    readonly desde: Momento;
    readonly motivo: MotivoSinAnalizar;
  } | null;
  readonly porRevisar: number;
  /** Se borraron sin analizar o sin revisar, en las últimas 24 horas. */
  readonly vencidas: number;
}

/**
 * Un ajuste guardado del cliente no se puede leer. Con `con_valor_habitual` Vigía sigue analizando; con `sin_analisis`,
 * no. El texto lo pone la pantalla y no dice cuál ajuste.
 */
export type AjusteIlegible = "con_valor_habitual" | "sin_analisis";

export interface DatosAhora {
  readonly mensaje: MensajeAgente;
  readonly horas: HorasDelDia;
  readonly lectura: LecturaAhora;
  readonly pendientes: PendientesAhora;
  /** Falta si todos los ajustes se leen. */
  readonly ajuste?: AjusteIlegible;
}

export type PreguntaAhora =
  | { readonly origen: "opcion"; readonly opcionId: string; readonly texto: string }
  | { readonly origen: "escrita"; readonly texto: string };

/** La respuesta la arma el código con conteos. Texto plano. */
export interface RespuestaAhora {
  /** Cambia con cada respuesta. */
  readonly id: string;
  readonly pregunta: PreguntaAhora;
  readonly texto: string;
  readonly calculada: Momento;
}

/** No se pudo cargar: con lo último que se supo a la vista, o ya sin datos. */
export type FalloDeCarga<ConDatos extends boolean> = {
  readonly tipo: "error";
  readonly operacion: "cargar";
  /** El pedido no llegó a ninguna parte. Sin esto, algo contestó y no sirvió, o no contestó a tiempo. */
  readonly sinConexion?: true;
} & (ConDatos extends true
  ? { readonly datos: DatosAhora; readonly respuesta?: RespuestaAhora }
  : {
      readonly datos?: undefined;
      /** Desde cuándo no se sabe nada de Vigía: la última vez que contestó, con la hora del equipo. */
      readonly desde?: Momento;
    });

/** `datos` en `cargando` y en `error` de carga es lo último que se supo: la pantalla lo sigue mostrando. */
export type EstadoAhora =
  | { readonly tipo: "cargando"; readonly datos?: DatosAhora; readonly respuesta?: RespuestaAhora }
  /** Solo «nunca he leído nada». Si ya hubo lectura es `listo`, aunque hoy no haya llegado nada o esté desconectada. */
  | { readonly tipo: "sin_datos"; readonly lectura: LecturaAhora; readonly ajuste?: AjusteIlegible }
  | { readonly tipo: "listo"; readonly datos: DatosAhora; readonly respuesta?: RespuestaAhora }
  | { readonly tipo: "pensando"; readonly pregunta: PreguntaAhora; readonly datos: DatosAhora }
  | FalloDeCarga<true>
  | FalloDeCarga<false>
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
 * - `respuesta` sigue visible cuando la actualización de fondo trae `datos` nuevos, mientras se recarga y si la recarga
 *   falla. Se quita con otra pregunta o al recargar la página. Solo va con `datos`.
 * - Tras reintentar se pasa siempre por un estado intermedio (`cargando` o `pensando`), aunque vuelva a fallar.
 * - Quien recibe `onReintentar` no pinta el estado nuevo de forma síncrona dentro de la llamada (`flushSync`): callaría
 *   el aviso de que se está reintentando.
 * - El servidor repite `normalizarPregunta` (ahora/pregunta.ts) sobre la pregunta y aplica `limpiarTexto`, del mismo
 *   archivo, al texto del agente. El tope de 300 es solo de la pregunta.
 * - En la entrega 1 el servidor rechaza las preguntas de origen `escrita`.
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
