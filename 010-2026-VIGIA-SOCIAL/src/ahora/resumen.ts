/**
 * La frontera entre la consulta SQL y las funciones puras de «Ahora»: conteos ya hechos, nunca un id de autor, cuenta o
 * publicación, ni texto.
 *
 * Para quien escribe el SQL:
 * - Toda hora es la de la mención en X (`creada_en`), no la de lectura.
 * - La ventana de alerta se cuenta desde `ahora`, NUNCA desde la última lectura: (ahora - ventanaMin, ahora]. La anterior
 *   es (ahora - 2·ventanaMin, ahora - ventanaMin]. Por eso una alerta sin lecturas nuevas se apaga sola.
 * - «Hoy» empieza en `medianocheDe(ahora, zona)` y los tramos son los de `tramosDeHoy(ahora, zona)`, en `tiempo.ts`.
 * - Una mención guardada que aún no entra a la cola de análisis cuenta como pendiente en todo: si no, una tanda recién
 *   leída podría pasar por calma.
 * - Todos los conteos salen de una sola sentencia: entre dos, un barrido los descuadra.
 * - Los autores se cuentan con `count(DISTINCT)` sobre la publicación, con LEFT JOIN: los nulos no avisan solos. Si
 *   falta alguna de las que entran en el conteo (se borró, o la retención no cubre el periodo), lo que se conoce es un
 *   piso: sostiene la alerta si por sí solo alcanza, y nunca da para decir calma.
 * - Lo vencido y aún sin cortar no lo ve la web, así que no se nota que falta. Si la retención no supera la ventana (el
 *   doble, para la anterior), `autoresEnContraOPendientes` va en `null`.
 * - Solo se cuentan menciones de otros, no lo que publica la persona vigilada.
 * - «Hoy» y los tramos incluyen su inicio y no el del siguiente: [desde, siguiente). El último llega hasta `ahora`.
 * - Un tema que ya no está en la lista del cliente se cuenta como «otro».
 */

/** Conteos de MENCIONES. Lo que sobra de `menciones` sin las otras tres partidas es `sin_texto` o `vencida`. */
export interface Conteos {
  /** Todas las recibidas. */
  readonly menciones: number;
  /** Estado `clasificada`. */
  readonly analizadas: number;
  /** Clasificadas con postura `en_contra`. */
  readonly enContra: number;
  /** Estado `pendiente`, o aún sin entrar a la cola. */
  readonly sinAnalizar: number;
  readonly porRevisar: number;
}

/** Conteos de AUTORES distintos. */
export interface Autores {
  /** |A|: con alguna mención en contra. Las que se conocen: es un piso si falta alguna publicación. */
  readonly autoresEnContra: number;
  /**
   * |A ∪ P|: en contra, o con algo sin clasificar por lo que sea (pendiente, por revisar, sin texto o vencida). Es la
   * unión, no la suma, y va completa: `null` si falta alguna publicación.
   */
  readonly autoresEnContraOPendientes: number | null;
}

/** Cuentas conocidas en contra en la ventana, por tema. Una cuenta puede estar en varios. */
export interface AutoresPorTema {
  /** Tal como está en la lista del cliente, o «otro». */
  readonly nombre: string;
  readonly autores: number;
}

export interface VentanaActual extends Conteos, Autores {
  /** Incluido «otro». Los temas en cero pueden faltar. */
  readonly temas: readonly AutoresPorTema[];
}

export interface ConteosDeHoy extends Conteos {
  /**
   * `false` si de hoy pudo llegar algo que no está: no se ha terminado de leer desde la medianoche, se saltó una página, X cortó o
   * el texto se conserva menos que el día. Entonces lo de hoy no se niega ni se da por todo.
   */
  readonly completo: boolean;
}

export interface TemaDeHoy {
  /** Tal como está en la lista del cliente. */
  readonly nombre: string;
  /** Menciones, no cuentas. */
  readonly enContra: number;
  /** De las que están en contra, las de gravedad alta. */
  readonly enContraGravedadAlta: number;
  /** Autores distintos de las que están en contra; `null` si ya se borró alguna de esas publicaciones. */
  readonly autores: number | null;
}

export interface MencionGrave {
  readonly en: Date;
  /** `null` si es «otro» o el tema ya no está en la lista. */
  readonly tema: string | null;
}

export const GRAVES_RECIENTES = 3;

/** Clasificadas con gravedad `alta`: las de hoy y, además, las de la ventana que sean de antes de la medianoche. */
export interface GravedadAlta {
  readonly total: number;
  /** Cuántas de `total` son de antes de la medianoche. */
  readonly deAyer: number;
  /** De las `GRAVES_RECIENTES` más nuevas, las que conservan su hora exacta, la más reciente primero: puede venir vacía. */
  readonly recientes: readonly MencionGrave[];
}

export interface TramoResumen extends Conteos, Autores {
  /** Inicio del tramo de reloj, de `tramosDeHoy`. */
  readonly desde: Date;
}

/** Todo lo que falta, sin límite de día. */
export interface PendientesResumen {
  readonly sinAnalizar: number;
  /** `creada_en` de la más vieja de las que faltan; `null` si no falta ninguna. */
  readonly masViejaEn: Date | null;
  readonly porRevisar: number;
  /** `vencida` con `cerrada_en` en las últimas 24 horas. Ninguna frase la usa: es para lo pendiente del contrato. */
  readonly vencidas: number;
}

export interface Resumen {
  readonly ahora: Date;
  /** Zona IANA del cliente. */
  readonly zona: string;
  readonly ventanaMin: number;
  /** Hay nombres cargados para la cuenta conectada y `temas` no es `null`. */
  readonly configurado: boolean;
  readonly ventana: VentanaActual;
  /** `null` también si la lectura no cubrió todo ese periodo: un cero falso haría decir «Subieron». */
  readonly anterior: { readonly autoresEnContraOPendientes: number | null };
  readonly hoy: ConteosDeHoy;
  /**
   * Cuándo se guardó por última vez una mención posterior a la última lectura terminada: la guardó una que no terminó.
   * `null` si no hay. Sostiene la alerta, y lo contado no se fecha con esa última.
   */
  readonly parcialEn: Date | null;
  /** Un elemento por cada tema de la lista del cliente, en su orden, aunque hoy tenga cero. Sin «otro». */
  readonly temas: readonly TemaDeHoy[];
  readonly gravedadAlta: GravedadAlta;
  /** Todos los tramos de reloj de hoy, también los que están en cero. */
  readonly tramos: readonly [TramoResumen, ...TramoResumen[]];
  readonly pendientes: PendientesResumen;
}
